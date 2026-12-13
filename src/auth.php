<?php
declare(strict_types=1);

require_once __DIR__ . '/db.php';
require_once __DIR__ . '/institutions.php';

function start_session(): void
{
    if (session_status() === PHP_SESSION_NONE) {
        ini_set('session.cookie_httponly', '1');
        ini_set('session.cookie_samesite', 'Lax');
        ini_set('session.use_strict_mode', '1');
        session_name('coderoom_sid');
        session_start();
    }
}

function format_user_session(array $user): array
{
    return [
        'user_id'        => (int)($user['user_id'] ?? $user['id'] ?? 0),
        'first_name'     => $user['first_name'] ?? '',
        'middle_name'    => $user['middle_name'] ?? null,
        'last_name'      => $user['last_name'] ?? '',
        'email'          => $user['email'] ?? '',
        'role'           => $user['role'] ?? 'student',
        'is_admin'       => (bool)($user['is_admin'] ?? false),
        'student_number' => $user['student_number'] ?? null,
        'year_level'     => $user['year_level'] ?? null,
        'section'        => $user['section'] ?? null,
        'program'        => $user['program'] ?? 'BSCS',
        'institution_id' => (int)($user['institution_id'] ?? 0),
        'is_verified'    => (bool)($user['is_verified'] ?? true),
    ];
}

function is_valid_wmsu_email(string $email): bool
{
    if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
        return false;
    }
    $parts = explode('@', strtolower($email));
    if (count($parts) !== 2) {
        return false;
    }
    return resolve_institution_id(db(), $email) !== null;
}

function register_user(array $userData, ?PDO $pdo = null): array
{
    $pdo = $pdo ?? db();
    $firstName = trim($userData['first_name'] ?? '');
    $middleName = trim($userData['middle_name'] ?? '') ?: null;
    $lastName = trim($userData['last_name'] ?? '');
    $email = strtolower(trim($userData['email'] ?? ''));
    $password = (string)($userData['password'] ?? '');
    $studentNumber = strtoupper(trim($userData['student_number'] ?? '')) ?: null;
    $yearLevel = trim($userData['year_level'] ?? '') ?: null;
    $section = trim($userData['section'] ?? '') ?: null;
    $program = trim($userData['program'] ?? '') ?: 'BSCS';
    $role = $userData['role'] ?? 'student';
    $isAdmin = !empty($userData['is_admin']) ? 1 : 0;
    $isVerified = !empty($userData['is_verified']) ? 1 : 0;

    $validPrograms = ['BSCS', 'BSIT', 'ACT-AD', 'ACT-NT'];
    if (!in_array($program, $validPrograms, true)) {
        $program = 'BSCS';
    }

    $institutionId = institution_for_account($pdo, $email, $userData['institution_id'] ?? null);
    if ($institutionId === null) {
        throw new InvalidArgumentException('No registered institution matches this email domain');
    }

    if ($password === '') {
        throw new InvalidArgumentException('Password cannot be empty');
    }
    $passwordHash = password_hash($password, PASSWORD_DEFAULT);

    $check = $pdo->prepare('SELECT user_id FROM users WHERE email = ? LIMIT 1');
    $check->execute([$email]);
    $existing = $check->fetch();

    if ($existing) {
        throw new RuntimeException('User with this email already exists');
    } else {
        $ins = $pdo->prepare('
            INSERT INTO users (first_name, middle_name, last_name, email, password_hash, role, is_admin, student_number, year_level, section, program, institution_id, is_verified)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ');
        $ins->execute([$firstName, $middleName, $lastName, $email, $passwordHash, $role, $isAdmin, $studentNumber, $yearLevel, $section, $program, $institutionId, $isVerified]);
        $userId = (int)$pdo->lastInsertId();
    }

    return format_user_session([
        'user_id'        => $userId,
        'first_name'     => $firstName,
        'middle_name'    => $middleName,
        'last_name'      => $lastName,
        'email'          => $email,
        'role'           => $role,
        'is_admin'       => (bool)$isAdmin,
        'student_number' => $studentNumber,
        'year_level'     => $yearLevel,
        'section'        => $section,
        'program'        => $program,
        'institution_id' => $institutionId,
        'is_verified'    => (bool)$isVerified,
    ]);
}

/** Ties a session to the password it was opened with, so a password change signs other devices out. */
function password_fingerprint(string $hash): string
{
    return hash('sha256', $hash);
}

function login_user(array $userData): void
{
    start_session();
    session_regenerate_id(true);
    $_SESSION['user'] = $userData;
    $stmt = db()->prepare('SELECT password_hash FROM users WHERE user_id = ?');
    $stmt->execute([(int)$userData['user_id']]);
    $_SESSION['pw'] = password_fingerprint((string)$stmt->fetchColumn());
}

function current_user(): ?array
{
    static $checked = false;
    start_session();
    if (empty($_SESSION['user']['user_id'])) {
        return null;
    }

    if (!$checked) {
        $checked = true;
        try {
            $pdo = db();
            $stmt = $pdo->prepare('
                SELECT user_id, first_name, middle_name, last_name, email, role, is_admin,
                       student_number, year_level, section, program, institution_id, is_verified, password_hash
                FROM users
                WHERE user_id = ?
                LIMIT 1
            ');
            $stmt->execute([(int)$_SESSION['user']['user_id']]);
            $row = $stmt->fetch();
            if (!$row || (empty($row['is_verified']) && $row['role'] === 'student')
                || !hash_equals(password_fingerprint($row['password_hash']), (string)($_SESSION['pw'] ?? ''))) {
                $_SESSION = [];
                return null;
            }
            $_SESSION['user'] = format_user_session($row);
        } catch (Throwable) {
            // Fail closed: never continue using cached role or tenant data when the account cannot be revalidated.
            $_SESSION = [];
            return null;
        }
    }

    return $_SESSION['user'] ?? null;
}

function require_auth(): array
{
    $u = current_user();
    if (!$u) {
        json_error('Unauthorized. Please sign in.', 401);
    }
    return $u;
}

function require_role(string $role): array
{
    $u = require_auth();
    if ($u['role'] !== $role) {
        json_error("Forbidden. Only {$role}s can access this resource.", 403);
    }
    return $u;
}

function require_admin(): array
{
    $u = require_auth();
    if (empty($u['is_admin'])) {
        json_error('Forbidden. Administrator privileges required.', 403);
    }
    return $u;
}
