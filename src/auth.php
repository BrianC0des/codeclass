<?php
declare(strict_types=1);

require_once __DIR__ . '/db.php';
require_once __DIR__ . '/academic.php';

const ROLES = ['admin', 'professor', 'student'];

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

/**
 * The account shape returned by /api/me, /api/login and the admin user list.
 * Students carry their section for the current term (from student_academic_records).
 */
function format_user_session(array $user): array
{
    $role = in_array($user['role'] ?? '', ROLES, true) ? $user['role'] : 'student';
    $sectionId = isset($user['section_id']) ? (int)$user['section_id'] : null;
    return [
        'user_id'              => (int)($user['user_id'] ?? 0),
        'first_name'           => $user['first_name'] ?? '',
        'middle_name'          => $user['middle_name'] ?? null,
        'last_name'            => $user['last_name'] ?? '',
        'email'                => $user['email'] ?? '',
        'role'                 => $role,
        'status'               => $user['status'] ?? 'active',
        'must_change_password' => (bool)($user['must_change_password'] ?? false),
        'student_number'       => $user['student_number'] ?? null,
        'section'              => $role === 'student' && $sectionId ? [
            'section_id'   => $sectionId,
            'program_code' => $user['program_code'] ?? null,
            'year_level'   => isset($user['year_level']) ? (int)$user['year_level'] : null,
            'name'         => $user['section_name'] ?? null,
            'label'        => section_label($user['program_code'] ?? null, $user['year_level'] ?? null, $user['section_name'] ?? null),
        ] : null,
    ];
}

/** Loads one account with its current-term section. */
function load_user(PDO $pdo, string $where, array $args): ?array
{
    $stmt = $pdo->prepare('SELECT u.*, ' . CURRENT_SECTION_COLUMNS . ' FROM users u ' . current_section_join('u') . " WHERE $where LIMIT 1");
    $stmt->execute($args);
    $row = $stmt->fetch();
    return $row ?: null;
}

function is_valid_school_email(string $email): bool
{
    return email_domain_allowed($email);
}

/**
 * Creates an account. Used by seeds, admin creation and professor roster import.
 * Pass temporary => true to force a password change at first login.
 */
function register_user(array $userData, ?PDO $pdo = null): array
{
    $pdo = $pdo ?? db();
    $firstName = trim((string)($userData['first_name'] ?? ''));
    $middleName = trim((string)($userData['middle_name'] ?? '')) ?: null;
    $lastName = trim((string)($userData['last_name'] ?? ''));
    $email = strtolower(trim((string)($userData['email'] ?? '')));
    $password = (string)($userData['password'] ?? '');
    $role = $userData['role'] ?? 'student';
    $studentNumber = $role === 'student' ? (strtoupper(trim((string)($userData['student_number'] ?? ''))) ?: null) : null;

    if (!in_array($role, ROLES, true)) {
        throw new InvalidArgumentException('Unknown role');
    }
    if ($firstName === '' || $lastName === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
        throw new InvalidArgumentException('First name, last name and a valid email are required');
    }
    if ($password === '') {
        throw new InvalidArgumentException('Password cannot be empty');
    }
    $check = $pdo->prepare('SELECT user_id FROM users WHERE email = ? LIMIT 1');
    $check->execute([$email]);
    if ($check->fetchColumn() !== false) {
        throw new RuntimeException('User with this email already exists');
    }
    $pdo->prepare('INSERT INTO users (first_name, middle_name, last_name, email, password_hash, role, student_number, is_verified, must_change_password)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        ->execute([$firstName, mb_substr((string)$middleName, 0, 60) ?: null, $lastName, $email, password_hash($password, PASSWORD_DEFAULT), $role, $studentNumber,
            !empty($userData['is_verified']) ? 1 : 0, !empty($userData['temporary']) ? 1 : 0]);
    $userId = (int)$pdo->lastInsertId();
    if ($role === 'student' && !empty($userData['section_id'])) {
        set_student_section($pdo, $userId, (int)$userData['section_id']);
    }
    return format_user_session(load_user($pdo, 'u.user_id = ?', [$userId]) ?? []);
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
            $row = load_user(db(), 'u.user_id = ?', [(int)$_SESSION['user']['user_id']]);
            if (!$row || $row['status'] !== 'active'
                || !hash_equals(password_fingerprint($row['password_hash']), (string)($_SESSION['pw'] ?? ''))) {
                $_SESSION = [];
                return null;
            }
            $_SESSION['user'] = format_user_session($row);
        } catch (Throwable) {
            // Fail closed: never continue with a cached role when the account cannot be revalidated.
            $_SESSION = [];
            return null;
        }
    }

    return $_SESSION['user'] ?? null;
}

/** Paths an account that must change its temporary password may still use. */
const PASSWORD_CHANGE_PATHS = ['/api/me', '/api/change-password', '/api/logout'];

function require_auth(): array
{
    $u = current_user();
    if (!$u) {
        json_error('Unauthorized. Please sign in.', 401);
    }
    $path = parse_url($_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH) ?: '';
    if ($u['must_change_password'] && !in_array($path, PASSWORD_CHANGE_PATHS, true)) {
        json_response(['error' => 'Change your temporary password before continuing.', 'code' => 'password_change_required'], 403);
    }
    return $u;
}

function require_role(string ...$roles): array
{
    $u = require_auth();
    if (!in_array($u['role'], $roles, true)) {
        json_error('Forbidden. This action is not available for your role.', 403);
    }
    return $u;
}

function require_admin(): array
{
    return require_role('admin');
}

function require_professor(): array
{
    return require_role('professor');
}

function require_student(): array
{
    return require_role('student');
}
