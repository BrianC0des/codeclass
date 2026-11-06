<?php
declare(strict_types=1);

require_once __DIR__ . '/../db.php';
require_once __DIR__ . '/../response.php';
require_once __DIR__ . '/../auth.php';
require_once __DIR__ . '/../term.php';

function handle_admin_routes(string $method, string $path): bool
{
    if (!str_starts_with($path, '/api/admin')) {
        return false;
    }

    $admin = require_admin();
    $pdo = db();

    // POST /api/admin/academic-term (Configure School Year & Semester)
    if ($method === 'POST' && $path === '/api/admin/academic-term') {
        $body = read_json();
        $mode = in_array($body['term_mode'] ?? '', ['auto', 'manual'], true) ? $body['term_mode'] : 'auto';
        $schoolYear = trim($body['school_year'] ?? '');
        $semester = trim($body['semester'] ?? '');

        $upsert = $pdo->prepare('
            INSERT INTO system_settings (setting_key, setting_value)
            VALUES (?, ?)
            ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)
        ');

        $upsert->execute(['term_mode', $mode]);
        if ($schoolYear !== '') {
            $upsert->execute(['school_year', $schoolYear]);
        }
        if ($semester !== '') {
            $upsert->execute(['semester', $semester]);
        }

        json_response(get_academic_term_config($pdo));
        return true;
    }

    // GET /api/admin/overview
    if ($method === 'GET' && $path === '/api/admin/overview') {
        $students = (int)$pdo->query('SELECT COUNT(*) FROM users WHERE role = "student"')->fetchColumn();
        $professors = (int)$pdo->query('SELECT COUNT(*) FROM users WHERE role = "professor"')->fetchColumn();
        $rooms = (int)$pdo->query('SELECT COUNT(*) FROM rooms')->fetchColumn();
        $submissions = (int)$pdo->query('SELECT COUNT(*) FROM submissions WHERE status != "in_progress"')->fetchColumn();

        json_response([
            'students'    => $students,
            'professors'  => $professors,
            'rooms'       => $rooms,
            'submissions' => $submissions,
        ]);
        return true;
    }

    // GET /api/admin/users
    if ($method === 'GET' && $path === '/api/admin/users') {
        $stmt = $pdo->query('
            SELECT user_id, first_name, middle_name, last_name, email, role, is_admin, student_number, year_level, section
            FROM users
            ORDER BY user_id DESC
        ');
        $users = array_map(function ($u) {
            $u['is_admin'] = (bool)$u['is_admin'];
            return $u;
        }, $stmt->fetchAll());

        json_response(['users' => $users]);
        return true;
    }

    // POST /api/admin/users (Add professor)
    if ($method === 'POST' && $path === '/api/admin/users') {
        $body = read_json();
        $firstName = trim($body['first_name'] ?? '');
        $middleName = trim($body['middle_name'] ?? '') ?: null;
        $lastName = trim($body['last_name'] ?? '');
        $email = strtolower(trim($body['email'] ?? ''));
        $password = (string)($body['password'] ?? '');
        $isAdmin = !empty($body['is_admin']) ? 1 : 0;

        if ($firstName === '' || $lastName === '' || $email === '' || $password === '') {
            json_error('All fields (first name, last name, email, password) are required');
        }

        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
            json_error('Invalid email address format');
        }

        if (strlen($password) < 8) {
            json_error('Password must be at least 8 characters long');
        }

        $check = $pdo->prepare('SELECT user_id FROM users WHERE email = ? LIMIT 1');
        $check->execute([$email]);
        if ($check->fetch()) {
            json_error('A user with this email address already exists');
        }

        $passwordHash = password_hash($password, PASSWORD_DEFAULT);
        $stmt = $pdo->prepare('
            INSERT INTO users (first_name, middle_name, last_name, email, password_hash, role, is_admin)
            VALUES (?, ?, ?, ?, ?, "professor", ?)
        ');
        $stmt->execute([$firstName, $middleName, $lastName, $email, $passwordHash, $isAdmin]);
        $newId = (int)$pdo->lastInsertId();

        json_response([
            'user' => [
                'user_id'     => $newId,
                'first_name'  => $firstName,
                'middle_name' => $middleName,
                'last_name'   => $lastName,
                'email'       => $email,
                'role'        => 'professor',
                'is_admin'    => (bool)$isAdmin,
            ]
        ], 201);
        return true;
    }

    // POST /api/admin/users/:id/reset-password
    if ($method === 'POST' && preg_match('#^/api/admin/users/(\d+)/reset-password$#', $path, $m)) {
        $targetUserId = (int)$m[1];
        $body = read_json();
        $newPassword = (string)($body['password'] ?? '');

        if (strlen($newPassword) < 8) {
            json_error('Password must be at least 8 characters long');
        }

        $check = $pdo->prepare('SELECT user_id FROM users WHERE user_id = ? LIMIT 1');
        $check->execute([$targetUserId]);
        if (!$check->fetch()) {
            json_error('User not found', 404);
        }

        $hash = password_hash($newPassword, PASSWORD_DEFAULT);
        $upd = $pdo->prepare('UPDATE users SET password_hash = ? WHERE user_id = ?');
        $upd->execute([$hash, $targetUserId]);

        json_response(['success' => true]);
        return true;
    }

    // DELETE /api/admin/users/:id
    if ($method === 'DELETE' && preg_match('#^/api/admin/users/(\d+)$#', $path, $m)) {
        $targetUserId = (int)$m[1];

        if ($targetUserId === (int)$admin['user_id']) {
            json_error('You cannot delete your own account', 400);
        }

        $check = $pdo->prepare('SELECT user_id FROM users WHERE user_id = ? LIMIT 1');
        $check->execute([$targetUserId]);
        if (!$check->fetch()) {
            json_error('User not found', 404);
        }

        $del = $pdo->prepare('DELETE FROM users WHERE user_id = ?');
        $del->execute([$targetUserId]);

        json_response(['success' => true]);
        return true;
    }

    return false;
}
