<?php
declare(strict_types=1);

require_once __DIR__ . '/../db.php';
require_once __DIR__ . '/../response.php';
require_once __DIR__ . '/../auth.php';

function format_user_payload(array $user): array
{
    return format_user_session($user);
}

/**
 * Demo accounts for the sign-in selector. These carry passwords, so they are returned only when DEMO_LOGIN
 * is on and the browser runs on this computer and uses a localhost address. Everyone else gets an empty list.
 */
function demo_accounts(): array
{
    $cfg = require __DIR__ . '/../../config.php';
    $host = strtolower((string)preg_replace('/:\d+$/', '', $_SERVER['HTTP_HOST'] ?? ''));
    $file = __DIR__ . '/../../.demo-credentials.json';
    if (empty($cfg['demo_login'])
        || !in_array($_SERVER['REMOTE_ADDR'] ?? '', ['127.0.0.1', '::1'], true)
        || !in_array($host, ['localhost', '127.0.0.1', '[::1]'], true)
        || !is_readable($file)) {
        return [];
    }
    $accounts = [];
    foreach ((array)json_decode((string)file_get_contents($file), true) as $key => $account) {
        if (isset($account['email'], $account['password'])) {
            $accounts[] = [
                'label' => ucfirst((string)preg_replace('/(\d+)$/', ' $1', (string)$key)),
                'email' => $account['email'],
                'password' => $account['password'],
            ];
        }
    }
    return $accounts;
}

function handle_auth_routes(string $method, string $path): bool
{
    // Student accounts are provisioned by professors through their classroom rosters.
    // Public self-registration is disabled for the local-only deployment.
    if ($method === 'POST' && $path === '/api/register') {
        json_error('Student accounts are created by your professor. Contact your professor to be added to the class roster.', 403);
    }

    if ($method === 'GET' && $path === '/api/demo-accounts') {
        header('Cache-Control: no-store');
        json_response(['accounts' => demo_accounts()]);
    }

    // Legacy compatibility: email verification is no longer part of offline registration.
    if ($method === 'POST' && $path === '/api/resend-otp') {
        json_error('Email verification is no longer required. For offline password recovery, contact your administrator.', 400);
    }

    // 2. Login (local password check with brute-force lockout; no email verification required)
    if ($method === 'POST' && $path === '/api/login') {
        $body = read_json();
        $identifier = trim((string)($body['identifier'] ?? $body['email'] ?? ''));
        $email = strtolower($identifier);
        $studentNumber = strtoupper($identifier);
        $password = (string)($body['password'] ?? '');

        if ($identifier === '' || $password === '') {
            json_error('Enter your school email or Student ID and password');
        }

        $pdo = db();
        $lookupEmail = $email;
        if (str_ends_with($email, '@school.edu.ph')) {
            $prefix = explode('@', $email)[0];
            $candidate = $prefix . '@wmsu.edu.ph';
            $aliasCheck = $pdo->prepare('SELECT user_id FROM users WHERE email = ? LIMIT 1');
            $aliasCheck->execute([$candidate]);
            if ($aliasCheck->fetch()) {
                $lookupEmail = $candidate;
            }
        }

        $stmt = $pdo->prepare('
            SELECT user_id, first_name, middle_name, last_name, email, password_hash, role,
                   student_number, status, must_change_password, failed_login_attempts,
                   (locked_until IS NOT NULL AND locked_until > NOW()) AS is_locked,
                   (locked_until IS NOT NULL AND locked_until <= NOW()) AS lock_expired
            FROM users
            WHERE email = ? OR student_number = ?
            LIMIT 1
        ');
        $stmt->execute([$lookupEmail, $studentNumber]);
        $user = $stmt->fetch();

        if ($user && (bool)$user['is_locked']) {
            json_error('Account temporarily locked due to 5 failed login attempts. Try again in 5 minutes or ask your administrator for a password reset.', 429);
        }

        if (!$user || !password_verify($password, $user['password_hash'])) {
            if ($user) {
                $attempts = (bool)$user['lock_expired'] ? 1 : (int)$user['failed_login_attempts'] + 1;
                if ($attempts >= 5) {
                    $lockStmt = $pdo->prepare('UPDATE users SET failed_login_attempts = ?, locked_until = DATE_ADD(NOW(), INTERVAL 5 MINUTE) WHERE user_id = ?');
                    $lockStmt->execute([$attempts, (int)$user['user_id']]);
                    json_error('Too many failed attempts. Account locked for 5 minutes.', 429);
                } else {
                    $incStmt = $pdo->prepare('UPDATE users SET failed_login_attempts = ?, locked_until = NULL WHERE user_id = ?');
                    $incStmt->execute([$attempts, (int)$user['user_id']]);
                }
            }
            json_error('Invalid Student ID/email or password', 401);
        }

        // Reset failed attempts on valid password
        if ((int)$user['failed_login_attempts'] > 0) {
            $pdo->prepare('UPDATE users SET failed_login_attempts = 0, locked_until = NULL WHERE user_id = ?')
                ->execute([(int)$user['user_id']]);
        }

        if (($user['status'] ?? 'active') !== 'active') {
            json_error('This account has been deactivated. Contact your administrator.', 403);
        }

        $userData = format_user_payload(load_user($pdo, 'u.user_id = ?', [(int)$user['user_id']]) ?? $user);
        login_user($userData);

        json_response(['user' => $userData]);
        return true;
    }

    // Local-only deployment: password recovery is handled by the administrator.
    if ($method === 'POST' && in_array($path, ['/api/forgot-password', '/api/reset-password'], true)) {
        json_error('Email password recovery is unavailable on this local server. Ask your administrator to reset your password.', 503);
    }

    // 7. Authenticated Self-Service Change Password
    if ($method === 'POST' && $path === '/api/change-password') {
        $auth = require_auth();
        $body = read_json();
        $currentPassword = (string)($body['current_password'] ?? '');
        $newPassword = (string)($body['new_password'] ?? '');

        if ($currentPassword === '' || strlen($newPassword) < 8) {
            json_error('Enter your current password and a new password of at least 8 characters');
        }
        if (hash_equals($currentPassword, $newPassword)) {
            json_error('Choose a new password that is different from the current one');
        }

        $pdo = db();
        $stmt = $pdo->prepare('SELECT password_hash FROM users WHERE user_id = ? LIMIT 1');
        $stmt->execute([(int)$auth['user_id']]);
        $row = $stmt->fetch();

        if (!$row || !password_verify($currentPassword, $row['password_hash'])) {
            json_error('Current password is incorrect', 403);
        }

        $newHash = password_hash($newPassword, PASSWORD_DEFAULT);
        $pdo->prepare('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE user_id = ?')
            ->execute([$newHash, (int)$auth['user_id']]);
        start_session();
        session_regenerate_id(true);
        $_SESSION['pw'] = password_fingerprint($newHash);
        $_SESSION['user'] = format_user_session(load_user($pdo, 'u.user_id = ?', [(int)$auth['user_id']]));

        json_response(['success' => true, 'user' => $_SESSION['user']]);
        return true;
    }

    if ($method === 'POST' && $path === '/api/logout') {
        start_session();
        $_SESSION = [];
        if (ini_get('session.use_cookies')) {
            $params = session_get_cookie_params();
            setcookie(session_name(), '', time() - 42000,
                $params['path'], $params['domain'],
                $params['secure'], $params['httponly']
            );
        }
        session_destroy();
        json_response(['success' => true]);
        return true;
    }

    if ($method === 'GET' && $path === '/api/me') {
        $user = current_user();
        if (!$user) {
            json_error('Not authenticated', 401);
        }
        json_response(['user' => $user]);
        return true;
    }

    // User Settings: update profile fields, optional password, and session-stored preferences
    if ($method === 'PUT' && $path === '/api/settings') {
        $auth = require_auth();
        $body = read_json();
        $pdo = db();

        $stmt = $pdo->prepare('SELECT * FROM users WHERE user_id = ? LIMIT 1');
        $stmt->execute([(int)$auth['user_id']]);
        $user = $stmt->fetch();
        if (!$user) {
            json_error('User not found', 404);
        }

        $firstName  = array_key_exists('first_name', $body) ? trim((string)$body['first_name']) : $user['first_name'];
        $lastName   = array_key_exists('last_name', $body) ? trim((string)$body['last_name']) : $user['last_name'];
        $middleName = array_key_exists('middle_name', $body) ? (trim((string)$body['middle_name']) ?: null) : $user['middle_name'];

        if ($firstName === '') {
            json_error('First name is required');
        }
        if ($lastName === '') {
            json_error('Last name is required');
        }
        if (mb_strlen($firstName) > 60 || mb_strlen($lastName) > 60 || mb_strlen((string)$middleName) > 60) {
            json_error('Names must be at most 60 characters');
        }

        // Changing a password must prove the current one: POST /api/change-password.
        if (!empty($body['password'])) {
            json_error('Use Change password and enter your current password.', 400);
        }
        $pdo->prepare('UPDATE users SET first_name = ?, last_name = ?, middle_name = ? WHERE user_id = ?')
            ->execute([$firstName, $lastName, $middleName, (int)$auth['user_id']]);
        // Students choose their own section for the current term; closed terms are never changed.
        if ($auth['role'] === 'student' && !empty($body['section_id'])) {
            try {
                set_student_section($pdo, (int)$auth['user_id'], (int)$body['section_id']);
            } catch (InvalidArgumentException $e) {
                json_error($e->getMessage());
            }
        }
        $_SESSION['user'] = format_user_session(load_user($pdo, 'u.user_id = ?', [(int)$auth['user_id']]));

        if (array_key_exists('settings', $body) && is_array($body['settings'])) {
            $existing = $_SESSION['user']['settings'] ?? [];
            $_SESSION['user']['settings'] = array_merge($existing, $body['settings']);
        }

        json_response(['user' => $_SESSION['user']]);
        return true;
    }

    return false;
}
