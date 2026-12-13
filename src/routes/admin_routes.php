<?php
declare(strict_types=1);

require_once __DIR__ . '/../db.php';
require_once __DIR__ . '/../response.php';
require_once __DIR__ . '/../auth.php';
require_once __DIR__ . '/../term.php';

function handle_admin_routes(string $method, string $path): bool
{
    $pdo = db();

    // PHASE 5: GET /api/institutions (public or authenticated list of institutions and pricing tiers)
    if ($method === 'GET' && ($path === '/api/institutions' || $path === '/api/admin/institutions')) {
        $stmt = $pdo->query('
            SELECT id, name, short_name, domain, plan_tier, max_students, status, created_at
            FROM institutions
            ORDER BY id ASC
        ');
        $institutions = $stmt->fetchAll();
        json_response(['institutions' => $institutions]);
        return true;
    }

    if (!str_starts_with($path, '/api/admin')) {
        return false;
    }

    $admin = require_admin();

    // POST /api/admin/academic-term (Configure School Year & Semester)
    if ($method === 'POST' && $path === '/api/admin/academic-term') {
        $body = read_json();
        $mode = in_array($body['term_mode'] ?? '', ['auto', 'manual'], true) ? $body['term_mode'] : 'auto';
        $schoolYear = trim($body['school_year'] ?? '');
        $semester = trim($body['semester'] ?? '');

        save_academic_term($pdo, (int)$admin['institution_id'], $mode, $schoolYear, $semester);

        json_response(get_academic_term_config($pdo, (int)$admin['institution_id']));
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
            'schools'     => $pdo->query('
                SELECT i.id, i.name, i.short_name, i.domain, i.plan_tier, i.max_students, i.status,
                       (SELECT COUNT(*) FROM users u WHERE u.institution_id = i.id AND u.role = "student") AS student_count
                FROM institutions i ORDER BY i.name
            ')->fetchAll(),
            'logs'        => $pdo->query('
                SELECT l.log_id, l.action, l.details, l.created_at, CONCAT(u.first_name, " ", u.last_name) AS actor
                FROM admin_audit_logs l LEFT JOIN users u ON u.user_id = l.admin_id
                ORDER BY l.log_id DESC LIMIT 200
            ')->fetchAll(),
        ]);
        return true;
    }

    // PHASE 5: POST /api/admin/institutions (create school tenant)
    if ($method === 'POST' && $path === '/api/admin/institutions') {
        $body = read_json();
        $name = trim($body['name'] ?? '');
        $shortName = trim($body['short_name'] ?? '');
        $domain = strtolower(trim($body['domain'] ?? ''));
        $planTier = $body['plan_tier'] ?? 'institutional';
        $maxStudents = max(1, (int)($body['max_students'] ?? 5000));
        $status = $body['status'] ?? 'active';

        $validTiers = ['department', 'college', 'institutional'];
        if (!in_array($planTier, $validTiers, true)) {
            $planTier = 'institutional';
        }

        $validStatuses = ['active', 'trial', 'suspended'];
        if (!in_array($status, $validStatuses, true)) {
            $status = 'active';
        }

        if ($name === '' || $shortName === '' || $domain === '') {
            json_error('Institution name, short_name, and domain are required');
        }

        $chk = $pdo->prepare('SELECT id FROM institutions WHERE domain = ? LIMIT 1');
        $chk->execute([$domain]);
        if ($chk->fetch()) {
            json_error('An institution with this domain already exists', 409);
        }

        $stmt = $pdo->prepare('
            INSERT INTO institutions (name, short_name, domain, plan_tier, max_students, status)
            VALUES (?, ?, ?, ?, ?, ?)
        ');
        $stmt->execute([$name, $shortName, $domain, $planTier, $maxStudents, $status]);
        $newId = (int)$pdo->lastInsertId();

        json_response([
            'institution' => [
                'id'           => $newId,
                'name'         => $name,
                'short_name'   => $shortName,
                'domain'       => $domain,
                'plan_tier'    => $planTier,
                'max_students' => $maxStudents,
                'status'       => $status,
            ]
        ], 201);
        return true;
    }

    // PHASE 5: PUT /api/admin/institutions/:id (update tier/status/max_students)
    if ($method === 'PUT' && preg_match('#^/api/admin/institutions/(\d+)$#', $path, $m)) {
        $instId = (int)$m[1];
        $body = read_json();

        $stmt = $pdo->prepare('SELECT id, name, short_name, domain, plan_tier, max_students, status FROM institutions WHERE id = ? LIMIT 1');
        $stmt->execute([$instId]);
        $inst = $stmt->fetch();
        if (!$inst) {
            json_error('Institution not found', 404);
        }

        $name = trim($body['name'] ?? $inst['name']);
        $shortName = trim($body['short_name'] ?? $inst['short_name']);
        $domain = strtolower(trim($body['domain'] ?? $inst['domain']));
        $planTier = $body['plan_tier'] ?? $inst['plan_tier'];
        $maxStudents = isset($body['max_students']) ? max(1, (int)$body['max_students']) : (int)$inst['max_students'];
        $status = $body['status'] ?? $inst['status'];
        if ($name === '' || $shortName === '' || $domain === ''
            || !in_array($planTier, ['department', 'college', 'institutional'], true)
            || !in_array($status, ['active', 'trial', 'suspended'], true)) {
            json_error('Name, short name, domain, plan and status must all be valid.');
        }
        $taken = $pdo->prepare('SELECT 1 FROM institutions WHERE domain = ? AND id <> ?');
        $taken->execute([$domain, $instId]);
        if ($taken->fetchColumn()) {
            json_error('An institution with this domain already exists', 409);
        }

        $upd = $pdo->prepare('
            UPDATE institutions
            SET name = ?, short_name = ?, domain = ?, plan_tier = ?, max_students = ?, status = ?
            WHERE id = ?
        ');
        $upd->execute([$name, $shortName, $domain, $planTier, $maxStudents, $status, $instId]);

        json_response([
            'institution' => [
                'id'           => $instId,
                'name'         => $name,
                'short_name'   => $shortName,
                'domain'       => $domain,
                'plan_tier'    => $planTier,
                'max_students' => $maxStudents,
                'status'       => $status,
            ]
        ]);
        return true;
    }

    // GET /api/admin/users
    if ($method === 'GET' && $path === '/api/admin/users') {
        $stmt = $pdo->query('
            SELECT user_id, first_name, middle_name, last_name, email, role, is_admin,
                   student_number, year_level, section, program, institution_id, is_verified
            FROM users
            ORDER BY user_id DESC
        ');
        $users = array_map(function ($u) {
            $u['is_admin'] = (bool)$u['is_admin'];
            $u['is_verified'] = (bool)($u['is_verified'] ?? true);
            $u['institution_id'] = (int)($u['institution_id'] ?? 1);
            $u['program'] = $u['program'] ?? 'BSCS';
            return $u;
        }, $stmt->fetchAll());

        json_response(['users' => $users]);
        return true;
    }

    // POST /api/admin/users (Add user: professor or student)
    if ($method === 'POST' && $path === '/api/admin/users') {
        $body = read_json();
        $firstName = trim($body['first_name'] ?? '');
        $middleName = trim($body['middle_name'] ?? '') ?: null;
        $lastName = trim($body['last_name'] ?? '');
        $email = strtolower(trim($body['email'] ?? ''));
        $password = (string)($body['password'] ?? '');
        $role = in_array($body['role'] ?? '', ['student', 'professor'], true) ? $body['role'] : 'professor';
        $isAdmin = !empty($body['is_admin']) ? 1 : 0;
        if ($isAdmin && $role !== 'professor') {
            json_error('Only professors can be administrators.');
        }
        $studentNumber = trim($body['student_number'] ?? '') ?: null;
        $yearLevel = trim($body['year_level'] ?? '') ?: null;
        $section = trim($body['section'] ?? '') ?: null;
        $program = trim($body['program'] ?? '') ?: 'BSCS';
        $validPrograms = ['BSCS', 'BSIT', 'ACT-AD', 'ACT-NT'];
        if (!in_array($program, $validPrograms, true)) {
            $program = 'BSCS';
        }

        if ($firstName === '' || $lastName === '' || $email === '' || $password === '') {
            json_error('All fields (first name, last name, email, password) are required');
        }

        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
            json_error('Invalid email address format');
        }

        if (strlen($password) < 8) {
            json_error('Password must be at least 8 characters long');
        }

        $institutionId = institution_for_account($pdo, $email, $body['institution_id'] ?? null);
        if ($institutionId === null) {
            json_error('No registered school matches this email domain. Add the school first or choose one.');
        }

        $check = $pdo->prepare('SELECT user_id FROM users WHERE email = ? LIMIT 1');
        $check->execute([$email]);
        if ($check->fetch()) {
            json_error('A user with this email address already exists');
        }

        $passwordHash = password_hash($password, PASSWORD_DEFAULT);
        $stmt = $pdo->prepare('
            INSERT INTO users (first_name, middle_name, last_name, email, password_hash, role, is_admin, student_number, year_level, section, program, institution_id, is_verified)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
        ');
        $stmt->execute([$firstName, $middleName, $lastName, $email, $passwordHash, $role, $isAdmin, $studentNumber, $yearLevel, $section, $program, $institutionId]);
        $newId = (int)$pdo->lastInsertId();

        json_response([
            'user' => [
                'user_id'        => $newId,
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
                'is_verified'    => true,
            ]
        ], 201);
        return true;
    }

    // PUT /api/admin/users/:id (Update user)
    if ($method === 'PUT' && preg_match('#^/api/admin/users/(\d+)$#', $path, $m)) {
        $targetUserId = (int)$m[1];
        $body = read_json();

        $check = $pdo->prepare('SELECT * FROM users WHERE user_id = ? LIMIT 1');
        $check->execute([$targetUserId]);
        $user = $check->fetch();
        if (!$user) {
            json_error('User not found', 404);
        }

        $firstName = trim($body['first_name'] ?? $user['first_name']);
        $middleName = isset($body['middle_name']) ? (trim($body['middle_name']) ?: null) : $user['middle_name'];
        $lastName = trim($body['last_name'] ?? $user['last_name']);
        $email = strtolower(trim($body['email'] ?? $user['email']));
        $role = in_array($body['role'] ?? '', ['student', 'professor'], true) ? $body['role'] : $user['role'];
        $isAdmin = isset($body['is_admin']) ? (!empty($body['is_admin']) ? 1 : 0) : (int)$user['is_admin'];
        $studentNumber = isset($body['student_number']) ? (trim($body['student_number']) ?: null) : $user['student_number'];
        $yearLevel = isset($body['year_level']) ? (trim($body['year_level']) ?: null) : $user['year_level'];
        $section = isset($body['section']) ? (trim($body['section']) ?: null) : $user['section'];
        $program = trim($body['program'] ?? $user['program'] ?? 'BSCS');
        $institutionId = institution_for_account($pdo, $email, $body['institution_id'] ?? $user['institution_id']);
        if ($institutionId === null) {
            json_error('No registered school matches this email domain. Add the school first or choose one.');
        }
        $isVerified = isset($body['is_verified']) ? (!empty($body['is_verified']) ? 1 : 0) : (int)$user['is_verified'];

        $validPrograms = ['BSCS', 'BSIT', 'ACT-AD', 'ACT-NT'];
        if (!in_array($program, $validPrograms, true)) {
            $program = 'BSCS';
        }

        if ($isAdmin && $role !== 'professor') {
            json_error('Only professors can be administrators.');
        }
        if ($targetUserId === (int)$admin['user_id'] && !$isAdmin) {
            json_error('You cannot remove your own administrator access.');
        }

        $upd = $pdo->prepare('
            UPDATE users SET
                first_name = ?, middle_name = ?, last_name = ?, email = ?, role = ?, is_admin = ?,
                student_number = ?, year_level = ?, section = ?, program = ?, institution_id = ?, is_verified = ?
            WHERE user_id = ?
        ');
        $upd->execute([$firstName, $middleName, $lastName, $email, $role, $isAdmin, $studentNumber, $yearLevel, $section, $program, $institutionId, $isVerified, $targetUserId]);

        json_response([
            'user' => [
                'user_id'        => $targetUserId,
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
            ]
        ]);
        return true;
    }

    // PHASE 2: POST /api/admin/users/import (Bulk CSV/JSON Import)
    if ($method === 'POST' && $path === '/api/admin/users/import') {
        $body = read_json();
        $userList = $body['users'] ?? null;

        if (!is_array($userList) || count($userList) === 0) {
            json_error('Payload must contain a non-empty "users" array');
        }

        $imported = [];
        $skipped = [];
        $validPrograms = ['BSCS', 'BSIT', 'ACT-AD', 'ACT-NT'];

        $pdo->beginTransaction();
        try {
            foreach (array_values($userList) as $row => $u) {
                $firstName = trim($u['first_name'] ?? '');
                $lastName = trim($u['last_name'] ?? '');
                $middleName = trim($u['middle_name'] ?? '') ?: null;
                $studentNumber = strtoupper(trim($u['student_number'] ?? '')) ?: null;
                $email = strtolower(trim($u['email'] ?? ''));
                $role = in_array($u['role'] ?? '', ['student', 'professor'], true) ? $u['role'] : 'student';
                $program = trim($u['program'] ?? '') ?: 'BSCS';
                if (!in_array($program, $validPrograms, true)) {
                    $program = 'BSCS';
                }
                $yearLevel = trim($u['year_level'] ?? '') ?: '1st Year';
                $section = trim($u['section'] ?? '') ?: 'BSCS 1A';
                $password = (string)($u['password'] ?? '');
                $institutionId = institution_for_account($pdo, $email, $u['institution_id'] ?? null);

                if ($firstName === '' || $lastName === '' || $email === '' || $institutionId === null) {
                    $skipped[] = ['row' => $row + 1, 'email' => $email, 'reason' => $institutionId === null && $email !== ''
                        ? 'No school uses this email domain' : 'Name or email is missing'];
                    continue;
                }
                if ($password !== '' && strlen($password) < 8) {
                    $skipped[] = ['row' => $row + 1, 'email' => $email, 'reason' => 'Password is shorter than 8 characters'];
                    continue;
                }
                $temporary = null;

                // Upsert user (marking is_verified = 1 for lab readiness)
                $chk = $pdo->prepare('SELECT user_id FROM users WHERE email = ? LIMIT 1');
                $chk->execute([$email]);
                $existing = $chk->fetch();

                if ($existing) {
                    // Columns missing from the file keep what the account already has, the password included.
                    $given = static fn (string $key, mixed $value) => trim((string)($u[$key] ?? '')) !== '' ? $value : null;
                    $passwordHash = $password !== '' ? password_hash($password, PASSWORD_DEFAULT) : null;
                    $uid = (int)$existing['user_id'];
                    $upd = $pdo->prepare('
                        UPDATE users SET
                            first_name = ?, middle_name = COALESCE(?, middle_name), last_name = ?,
                            password_hash = COALESCE(?, password_hash), role = COALESCE(?, role),
                            student_number = COALESCE(?, student_number), year_level = COALESCE(?, year_level),
                            section = COALESCE(?, section), program = COALESCE(?, program),
                            institution_id = ?, is_verified = 1
                        WHERE user_id = ?
                    ');
                    $upd->execute([
                        $firstName, $middleName, $lastName, $passwordHash, $given('role', $role), $studentNumber,
                        $given('year_level', $yearLevel), $given('section', $section), $given('program', $program), $institutionId, $uid,
                    ]);
                } else {
                    if ($password === '') {
                        $password = $temporary = bin2hex(random_bytes(5));
                    }
                    $passwordHash = password_hash($password, PASSWORD_DEFAULT);
                    $ins = $pdo->prepare('
                        INSERT INTO users (first_name, middle_name, last_name, email, password_hash, role, is_admin, student_number, year_level, section, program, institution_id, is_verified)
                        VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, 1)
                    ');
                    $ins->execute([$firstName, $middleName, $lastName, $email, $passwordHash, $role, $studentNumber, $yearLevel, $section, $program, $institutionId]);
                    $uid = (int)$pdo->lastInsertId();
                }

                $imported[] = [
                    'user_id'        => $uid,
                    'first_name'     => $firstName,
                    'middle_name'    => $middleName,
                    'last_name'      => $lastName,
                    'email'          => $email,
                    'role'           => $role,
                    'student_number' => $studentNumber,
                    'program'        => $program,
                    'year_level'     => $yearLevel,
                    'section'        => $section,
                    'institution_id' => $institutionId,
                    'is_verified'    => true,
                    'temporary_password' => $temporary, // shown once, only for new accounts without a password
                ];
            }

            // Log admin audit event
            $auditStmt = $pdo->prepare('
                INSERT INTO admin_audit_logs (admin_id, action, details)
                VALUES (?, "bulk_user_import", ?)
            ');
            $auditStmt->execute([
                (int)$admin['user_id'],
                json_encode(['imported_count' => count($imported)], JSON_UNESCAPED_SLASHES)
            ]);

            $pdo->commit();

            json_response([
                'imported' => count($imported),
                'skipped'  => $skipped,
                'users'    => $imported,
            ], 201);
            return true;
        } catch (Throwable $e) {
            $pdo->rollBack();
            error_log((string)$e);
            json_error('Nothing was imported. Check the file for duplicate Student IDs or invalid values.', 500);
        }
    }

    // POST /api/admin/users/:id/verify (Offline Lab 1-click verification override)
    if ($method === 'POST' && preg_match('#^/api/admin/users/(\d+)/verify$#', $path, $m)) {
        $targetUserId = (int)$m[1];
        $upd = $pdo->prepare('
            UPDATE users
            SET is_verified = 1, otp_code = NULL, otp_purpose = NULL, otp_expires_at = NULL,
                failed_login_attempts = 0, locked_until = NULL
            WHERE user_id = ?
        ');
        $upd->execute([$targetUserId]);
        json_response(['success' => true]);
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
        $upd = $pdo->prepare('UPDATE users SET password_hash = ?, is_verified = 1, failed_login_attempts = 0, locked_until = NULL WHERE user_id = ?');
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

        try {
            $pdo->prepare('DELETE FROM users WHERE user_id = ?')->execute([$targetUserId]);
        } catch (PDOException $e) {
            if ($e->getCode() !== '23000') {
                throw $e;
            }
            json_error('This account has classes or submitted work, so it cannot be deleted. Those records are kept.', 409);
        }

        json_response(['success' => true]);
        return true;
    }

    return false;
}
