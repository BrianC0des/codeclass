<?php
declare(strict_types=1);

require_once __DIR__ . '/../db.php';
require_once __DIR__ . '/../response.php';
require_once __DIR__ . '/../auth.php';

function handle_auth_routes(string $method, string $path): bool
{
    if ($method === 'POST' && $path === '/api/register') {
        $body = read_json();
        $firstName = trim($body['first_name'] ?? '');
        $middleName = trim($body['middle_name'] ?? '') ?: null;
        $lastName = trim($body['last_name'] ?? '');
        $email = strtolower(trim($body['email'] ?? ''));
        $password = $body['password'] ?? '';
        $studentNumber = trim($body['student_number'] ?? '') ?: null;
        $yearLevel = trim($body['year_level'] ?? '') ?: null;
        $section = trim($body['section'] ?? '') ?: null;

        $validYears = ['1st Year', '2nd Year', '3rd Year', '4th Year'];
        if ($yearLevel === null || !in_array($yearLevel, $validYears, true)) {
            $yearLevel = null;
        }

        if ($firstName === '' || $lastName === '' || $email === '' || $password === '' || $studentNumber === null || $yearLevel === null || $section === null) {
            json_error('All required fields (first name, last name, student ID, year level, section, email, password) must be filled');
        }

        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
            json_error('Invalid email address format');
        }

        if (strlen($password) < 8) {
            json_error('Password must be at least 8 characters long');
        }

        $pdo = db();
        $stmt = $pdo->prepare('SELECT user_id FROM users WHERE email = ? LIMIT 1');
        $stmt->execute([$email]);
        if ($stmt->fetch()) {
            json_error('An account with this email address already exists');
        }

        $passwordHash = password_hash($password, PASSWORD_DEFAULT);
        $insertStmt = $pdo->prepare('
            INSERT INTO users (first_name, middle_name, last_name, email, password_hash, role, is_admin, student_number, year_level, section)
            VALUES (?, ?, ?, ?, ?, "student", 0, ?, ?, ?)
        ');
        $insertStmt->execute([$firstName, $middleName, $lastName, $email, $passwordHash, $studentNumber, $yearLevel, $section]);
        $userId = (int)$pdo->lastInsertId();

        $userData = [
            'user_id'        => $userId,
            'first_name'     => $firstName,
            'middle_name'    => $middleName,
            'last_name'      => $lastName,
            'email'          => $email,
            'role'           => 'student',
            'is_admin'       => false,
            'student_number' => $studentNumber,
            'year_level'     => $yearLevel,
            'section'        => $section,
        ];

        start_session();
        $_SESSION['user'] = $userData;

        json_response(['user' => $userData], 201);
        return true;
    }

    if ($method === 'POST' && $path === '/api/login') {
        $body = read_json();
        $email = strtolower(trim($body['email'] ?? ''));
        $password = (string)($body['password'] ?? '');

        if ($email === '' || $password === '') {
            json_error('Please enter both email and password');
        }

        $pdo = db();
        $stmt = $pdo->prepare('SELECT user_id, first_name, middle_name, last_name, email, password_hash, role, is_admin, student_number, year_level, section FROM users WHERE email = ? LIMIT 1');
        $stmt->execute([$email]);
        $user = $stmt->fetch();

        if (!$user || !password_verify($password, $user['password_hash'])) {
            json_error('Invalid email or password', 401);
        }

        $userData = [
            'user_id'        => (int)$user['user_id'],
            'first_name'     => $user['first_name'],
            'middle_name'    => $user['middle_name'],
            'last_name'      => $user['last_name'],
            'email'          => $user['email'],
            'role'           => $user['role'],
            'is_admin'       => (bool)$user['is_admin'],
            'student_number' => $user['student_number'] ?? null,
            'year_level'     => $user['year_level'] ?? null,
            'section'        => $user['section'] ?? null,
        ];

        start_session();
        $_SESSION['user'] = $userData;

        json_response(['user' => $userData]);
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

    return false;
}
