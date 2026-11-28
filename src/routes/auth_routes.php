<?php
declare(strict_types=1);

require_once __DIR__ . '/../db.php';
require_once __DIR__ . '/../response.php';
require_once __DIR__ . '/../auth.php';
require_once __DIR__ . '/../mailer.php';

function format_user_payload(array $user): array
{
    return format_user_session($user);
}

function issue_user_otp(PDO $pdo, int $userId, string $email, string $purpose, string $subject, string $label): array
{
    $otp = (string)random_int(100000, 999999);
    $otpHash = password_hash($otp, PASSWORD_DEFAULT);

    $upd = $pdo->prepare('
        UPDATE users
        SET otp_code = ?, otp_purpose = ?, otp_expires_at = DATE_ADD(NOW(), INTERVAL 10 MINUTE)
        WHERE user_id = ?
    ');
    $upd->execute([$otpHash, $purpose, $userId]);

    $sent = send_otp_email($email, $subject, $otp, $label);

    $cfg = is_file(__DIR__ . '/../../config.php') ? require __DIR__ . '/../../config.php' : [];
    $isOffline = !empty($cfg['offline_mode']);

    return [
        'smtp_sent'    => $sent,
        'dev_otp_hint' => (!$sent && $isOffline && $purpose === 'verify_email') ? $otp : null,
    ];
}

function handle_auth_routes(string $method, string $path): bool
{
    // 1. Student Registration (Requires @wmsu.edu.ph + Unique Student ID + 6-Digit OTP)
    if ($method === 'POST' && $path === '/api/register') {
        $body = read_json();
        $firstName = trim($body['first_name'] ?? '');
        $middleName = trim($body['middle_name'] ?? '') ?: null;
        $lastName = trim($body['last_name'] ?? '');
        $email = strtolower(trim($body['email'] ?? ''));
        $password = (string)($body['password'] ?? '');
        $studentNumber = strtoupper(trim($body['student_number'] ?? '')) ?: null;
        $yearLevel = trim($body['year_level'] ?? '') ?: null;
        $section = trim($body['section'] ?? '') ?: null;
        $program = trim($body['program'] ?? '') ?: 'BSCS';

        $validPrograms = ['BSCS', 'BSIT', 'ACT-AD', 'ACT-NT'];
        if (!in_array($program, $validPrograms, true)) {
            $program = 'BSCS';
        }

        $validYears = ['1st Year', '2nd Year', '3rd Year', '4th Year'];
        if ($yearLevel === null || !in_array($yearLevel, $validYears, true)) {
            $yearLevel = null;
        }

        if ($firstName === '' || $lastName === '' || $email === '' || $password === '' || $studentNumber === null || $yearLevel === null || $section === null) {
            json_error('All required fields (first name, last name, student ID, year level, section, email, password) must be filled');
        }

        if (!is_valid_wmsu_email($email)) {
            json_error('Please use your official @wmsu.edu.ph institutional email address or affiliated institution domain');
        }

        if (!preg_match('/^[A-Z0-9-]{5,20}$/', $studentNumber)) {
            json_error('Enter a valid Student ID format (e.g. 2023-01234)');
        }

        if (strlen($password) < 8) {
            json_error('Password must be at least 8 characters long');
        }

        $pdo = db();

        // Resolve institution_id from email domain
        $parts = explode('@', $email);
        $domain = $parts[1] ?? '';
        $instStmt = $pdo->prepare('SELECT id FROM institutions WHERE domain = ? LIMIT 1');
        $instStmt->execute([$domain]);
        $instRow = $instStmt->fetch();
        $institutionId = $instRow ? (int)$instRow['id'] : 1;

        // Check for existing email or student_number
        $stmt = $pdo->prepare('SELECT user_id, email, student_number, is_verified FROM users WHERE email = ? OR student_number = ? LIMIT 2');
        $stmt->execute([$email, $studentNumber]);
        $existingRows = $stmt->fetchAll();

        $passwordHash = password_hash($password, PASSWORD_DEFAULT);
        $userId = null;

        if (count($existingRows) === 1 && (int)$existingRows[0]['is_verified'] === 0 && $existingRows[0]['email'] === $email && $existingRows[0]['student_number'] === $studentNumber) {
            // Re-registration of an unverified account: update details and send fresh OTP
            $userId = (int)$existingRows[0]['user_id'];
            $upd = $pdo->prepare('
                UPDATE users
                SET first_name = ?, middle_name = ?, last_name = ?, password_hash = ?, year_level = ?, section = ?, program = ?, institution_id = ?
                WHERE user_id = ?
            ');
            $upd->execute([$firstName, $middleName, $lastName, $passwordHash, $yearLevel, $section, $program, $institutionId, $userId]);
        } elseif (!empty($existingRows)) {
            foreach ($existingRows as $row) {
                if ($row['email'] === $email) {
                    json_error('An account with this email address already exists');
                }
                if (strcasecmp((string)$row['student_number'], $studentNumber) === 0) {
                    json_error('This Student ID is already registered to an account. If someone else claimed your ID, contact your professor.');
                }
            }
            json_error('Account already exists');
        } else {
            $insertStmt = $pdo->prepare('
                INSERT INTO users (first_name, middle_name, last_name, email, password_hash, role, is_admin, student_number, year_level, section, program, institution_id, is_verified)
                VALUES (?, ?, ?, ?, ?, "student", 0, ?, ?, ?, ?, ?, 0)
            ');
            $insertStmt->execute([$firstName, $middleName, $lastName, $email, $passwordHash, $studentNumber, $yearLevel, $section, $program, $institutionId]);
            $userId = (int)$pdo->lastInsertId();
        }

        $otpResult = issue_user_otp(
            $pdo,
            $userId,
            $email,
            'verify_email',
            'CodeRoom - 6-Digit Email Verification Code',
            'Student Account Verification'
        );

        json_response([
            'requires_verification' => true,
            'email'                 => $email,
            'smtp_sent'             => $otpResult['smtp_sent'],
            'dev_otp_hint'          => $otpResult['dev_otp_hint'],
            'message'               => 'A 6-digit verification code has been sent to ' . $email,
        ], 201);
        return true;
    }

    // 2. Verify 6-Digit Email OTP
    if ($method === 'POST' && $path === '/api/verify-email') {
        $body = read_json();
        $email = strtolower(trim($body['email'] ?? ''));
        $code = trim((string)($body['code'] ?? ''));

        if ($email === '' || !preg_match('/^\d{6}$/', $code)) {
            json_error('Please enter a valid 6-digit verification code');
        }

        $pdo = db();
        $stmt = $pdo->prepare('
            SELECT user_id, first_name, middle_name, last_name, email, role, is_admin, student_number, year_level, section,
                   program, institution_id, is_verified, otp_code, otp_purpose,
                   (otp_expires_at IS NOT NULL AND otp_expires_at > NOW()) AS otp_valid
            FROM users
            WHERE email = ?
            LIMIT 1
        ');
        $stmt->execute([$email]);
        $user = $stmt->fetch();

        if (!$user) {
            json_error('Account not found', 404);
        }

        if ((int)$user['is_verified'] === 1) {
            json_error('This account is already verified. Please sign in with your password.');
        }

        if ($user['otp_purpose'] !== 'verify_email' || empty($user['otp_code']) || !(bool)$user['otp_valid']) {
            json_error('Verification code has expired. Please request a new code.');
        }

        if (!password_verify($code, $user['otp_code'])) {
            json_error('Invalid 6-digit verification code');
        }

        $upd = $pdo->prepare('
            UPDATE users
            SET is_verified = 1, otp_code = NULL, otp_purpose = NULL, otp_expires_at = NULL,
                failed_login_attempts = 0, locked_until = NULL
            WHERE user_id = ?
        ');
        $upd->execute([(int)$user['user_id']]);

        $user['is_verified'] = 1;
        $userData = format_user_payload($user);
        login_user($userData);

        json_response(['user' => $userData]);
        return true;
    }

    // 3. Resend 6-Digit OTP (Email Verification or Password Reset)
    if ($method === 'POST' && $path === '/api/resend-otp') {
        $body = read_json();
        $email = strtolower(trim($body['email'] ?? ''));
        $purpose = ($body['purpose'] ?? 'verify_email') === 'reset_password' ? 'reset_password' : 'verify_email';

        if ($email === '') {
            json_error('Email address is required');
        }

        $pdo = db();
        $stmt = $pdo->prepare('SELECT user_id, email, is_verified FROM users WHERE email = ? LIMIT 1');
        $stmt->execute([$email]);
        $user = $stmt->fetch();

        if (!$user) {
            json_error('No account found with that email address', 404);
        }

        if ($purpose === 'verify_email' && (int)$user['is_verified'] === 1) {
            json_error('This account is already verified. You can sign in directly.');
        }

        $subject = $purpose === 'reset_password'
            ? 'CodeRoom - 6-Digit Password Reset Code'
            : 'CodeRoom - 6-Digit Email Verification Code';
        $label = $purpose === 'reset_password' ? 'Password Reset' : 'Student Account Verification';

        $otpResult = issue_user_otp($pdo, (int)$user['user_id'], $email, $purpose, $subject, $label);

        json_response([
            'success'      => true,
            'smtp_sent'    => $otpResult['smtp_sent'],
            'dev_otp_hint' => $otpResult['dev_otp_hint'],
            'message'      => 'A new 6-digit code has been sent to ' . $email,
        ]);
        return true;
    }

    // 4. Login (Local MySQL Password Check + Brute-Force Lockout + Verification Gate)
    if ($method === 'POST' && $path === '/api/login') {
        $body = read_json();
        $email = strtolower(trim($body['email'] ?? ''));
        $password = (string)($body['password'] ?? '');

        if ($email === '' || $password === '') {
            json_error('Please enter both email and password');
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
            SELECT user_id, first_name, middle_name, last_name, email, password_hash, role, is_admin,
                   student_number, year_level, section, program, institution_id, is_verified, failed_login_attempts,
                   (locked_until IS NOT NULL AND locked_until > NOW()) AS is_locked
            FROM users
            WHERE email = ?
            LIMIT 1
        ');
        $stmt->execute([$lookupEmail]);
        $user = $stmt->fetch();

        if ($user && (bool)$user['is_locked']) {
            json_error('Account temporarily locked due to 5 failed login attempts. Try again in 5 minutes or use Forgot Password.', 429);
        }

        if (!$user || !password_verify($password, $user['password_hash'])) {
            if ($user) {
                $attempts = (int)$user['failed_login_attempts'] + 1;
                if ($attempts >= 5) {
                    $lockStmt = $pdo->prepare('UPDATE users SET failed_login_attempts = ?, locked_until = DATE_ADD(NOW(), INTERVAL 5 MINUTE) WHERE user_id = ?');
                    $lockStmt->execute([$attempts, (int)$user['user_id']]);
                    json_error('Too many failed attempts. Account locked for 5 minutes.', 429);
                } else {
                    $incStmt = $pdo->prepare('UPDATE users SET failed_login_attempts = ? WHERE user_id = ?');
                    $incStmt->execute([$attempts, (int)$user['user_id']]);
                }
            }
            json_error('Invalid email or password', 401);
        }

        // Reset failed attempts on valid password
        if ((int)$user['failed_login_attempts'] > 0) {
            $pdo->prepare('UPDATE users SET failed_login_attempts = 0, locked_until = NULL WHERE user_id = ?')
                ->execute([(int)$user['user_id']]);
        }

        // If student is not yet verified, trigger OTP verification screen
        if ($user['role'] === 'student' && (int)$user['is_verified'] === 0) {
            $otpResult = issue_user_otp(
                $pdo,
                (int)$user['user_id'],
                $user['email'],
                'verify_email',
                'CodeRoom - 6-Digit Email Verification Code',
                'Student Account Verification'
            );
            json_response([
                'requires_verification' => true,
                'email'                 => $user['email'],
                'smtp_sent'             => $otpResult['smtp_sent'],
                'dev_otp_hint'          => $otpResult['dev_otp_hint'],
                'message'               => 'Please verify your @wmsu.edu.ph email with the 6-digit OTP code before signing in.',
            ]);
            return true;
        }

        $userData = format_user_payload($user);
        login_user($userData);

        json_response(['user' => $userData]);
        return true;
    }

    // 5. Forgot Password — Request 6-Digit OTP
    if ($method === 'POST' && $path === '/api/forgot-password') {
        $body = read_json();
        $email = strtolower(trim($body['email'] ?? ''));
        $studentNumber = strtoupper(trim($body['student_number'] ?? ''));

        if ($email === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
            json_error('Please enter a valid email address');
        }

        $pdo = db();
        $stmt = $pdo->prepare('SELECT user_id, email, role, student_number FROM users WHERE email = ? LIMIT 1');
        $stmt->execute([$email]);
        $user = $stmt->fetch();

        if (!$user) {
            json_error('No account found matching that email address', 404);
        }

        if ($user['role'] === 'student') {
            if ($studentNumber === '') {
                json_error('Students must also provide their registered Student ID (e.g. 2023-01001) to verify identity');
            }
            if (strcasecmp((string)$user['student_number'], $studentNumber) !== 0) {
                json_error('The Student ID entered does not match the record for this email address', 403);
            }
        }

        $otpResult = issue_user_otp(
            $pdo,
            (int)$user['user_id'],
            $user['email'],
            'reset_password',
            'CodeRoom - 6-Digit Password Reset Code',
            'Password Reset'
        );

        json_response([
            'success'      => true,
            'email'        => $user['email'],
            'smtp_sent'    => $otpResult['smtp_sent'],
            'dev_otp_hint' => $otpResult['dev_otp_hint'],
            'message'      => 'A 6-digit password reset code has been sent to ' . $user['email'],
        ]);
        return true;
    }

    // 6. Reset Password with 6-Digit OTP
    if ($method === 'POST' && $path === '/api/reset-password') {
        $body = read_json();
        $email = strtolower(trim($body['email'] ?? ''));
        $code = trim((string)($body['code'] ?? ''));
        $newPassword = (string)($body['new_password'] ?? '');

        if ($email === '' || !preg_match('/^\d{6}$/', $code)) {
            json_error('Please enter a valid 6-digit reset code');
        }

        if (strlen($newPassword) < 8) {
            json_error('New password must be at least 8 characters long');
        }

        $pdo = db();
        $stmt = $pdo->prepare('
            SELECT user_id, otp_code, otp_purpose,
                   (otp_expires_at IS NOT NULL AND otp_expires_at > NOW()) AS otp_valid
            FROM users
            WHERE email = ?
            LIMIT 1
        ');
        $stmt->execute([$email]);
        $user = $stmt->fetch();

        if (!$user || $user['otp_purpose'] !== 'reset_password' || empty($user['otp_code']) || !(bool)$user['otp_valid']) {
            json_error('Reset code has expired or is invalid. Please request a new code.');
        }

        if (!password_verify($code, $user['otp_code'])) {
            json_error('Incorrect 6-digit reset code');
        }

        $hash = password_hash($newPassword, PASSWORD_DEFAULT);
        $upd = $pdo->prepare('
            UPDATE users
            SET password_hash = ?, is_verified = 1,
                otp_code = NULL, otp_purpose = NULL, otp_expires_at = NULL,
                failed_login_attempts = 0, locked_until = NULL
            WHERE user_id = ?
        ');
        $upd->execute([$hash, (int)$user['user_id']]);

        json_response([
            'success' => true,
            'message' => 'Your password has been reset. You can now sign in.',
        ]);
        return true;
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

        $pdo = db();
        $stmt = $pdo->prepare('SELECT password_hash FROM users WHERE user_id = ? LIMIT 1');
        $stmt->execute([(int)$auth['user_id']]);
        $row = $stmt->fetch();

        if (!$row || !password_verify($currentPassword, $row['password_hash'])) {
            json_error('Current password is incorrect', 403);
        }

        $newHash = password_hash($newPassword, PASSWORD_DEFAULT);
        $pdo->prepare('UPDATE users SET password_hash = ? WHERE user_id = ?')
            ->execute([$newHash, (int)$auth['user_id']]);

        json_response(['success' => true]);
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
        $program    = array_key_exists('program', $body) ? trim((string)$body['program']) : $user['program'];
        $yearLevel  = array_key_exists('year_level', $body) ? (trim((string)$body['year_level']) ?: null) : $user['year_level'];
        $section    = array_key_exists('section', $body) ? (trim((string)$body['section']) ?: null) : $user['section'];

        if ($firstName === '') {
            json_error('First name is required');
        }
        if ($lastName === '') {
            json_error('Last name is required');
        }

        $newPassword = isset($body['password']) ? (string)$body['password'] : '';
        if ($newPassword !== '') {
            if (strlen($newPassword) < 8) {
                json_error('New password must be at least 8 characters');
            }
            $hash = password_hash($newPassword, PASSWORD_DEFAULT);
            $pdo->prepare('
                UPDATE users
                SET first_name = ?, last_name = ?, middle_name = ?, program = ?, year_level = ?, section = ?, password_hash = ?
                WHERE user_id = ?
            ')->execute([$firstName, $lastName, $middleName, $program, $yearLevel, $section, $hash, (int)$auth['user_id']]);
        } else {
            $pdo->prepare('
                UPDATE users
                SET first_name = ?, last_name = ?, middle_name = ?, program = ?, year_level = ?, section = ?
                WHERE user_id = ?
            ')->execute([$firstName, $lastName, $middleName, $program, $yearLevel, $section, (int)$auth['user_id']]);
        }

        $stmt->execute([(int)$auth['user_id']]);
        $refreshed = $stmt->fetch();
        $_SESSION['user'] = format_user_session($refreshed);

        if (array_key_exists('settings', $body) && is_array($body['settings'])) {
            $existing = $_SESSION['user']['settings'] ?? [];
            $_SESSION['user']['settings'] = array_merge($existing, $body['settings']);
        }

        json_response(['user' => $_SESSION['user']]);
        return true;
    }

    // FIX 1: Instant dev role switcher
    if ($method === 'POST' && $path === '/api/prototype-role') {
        $body = read_json();
        $role = strtolower(trim((string)($body['role'] ?? '')));
        if (!in_array($role, ['student', 'professor', 'admin'], true)) {
            json_error('Invalid role. Must be student, professor, or admin', 400);
        }

        $pdo = db();
        if ($role === 'admin') {
            $stmt = $pdo->query('
                SELECT user_id, first_name, middle_name, last_name, email, role, is_admin,
                       student_number, year_level, section, program, institution_id, is_verified
                FROM users
                WHERE role = "admin" OR is_admin = 1
                ORDER BY user_id ASC
                LIMIT 1
            ');
        } else {
            $stmt = $pdo->prepare('
                SELECT user_id, first_name, middle_name, last_name, email, role, is_admin,
                       student_number, year_level, section, program, institution_id, is_verified
                FROM users
                WHERE role = ?
                ORDER BY user_id ASC
                LIMIT 1
            ');
            $stmt->execute([$role]);
        }

        $user = $stmt->fetch();
        if (!$user) {
            json_error("No prototype user found for role: {$role}", 404);
        }

        $userData = format_user_session($user);
        login_user($userData);

        json_response(['user' => $_SESSION['user']]);
        return true;
    }

    return false;
}
