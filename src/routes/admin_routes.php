<?php
declare(strict_types=1);

/**
 * Admin: accounts, programs, sections and academic terms. Admins never see classroom content,
 * submissions or grades (only counts). Public reads used by sign-up live here too.
 */

require_once __DIR__ . '/../db.php';
require_once __DIR__ . '/../response.php';
require_once __DIR__ . '/../auth.php';
require_once __DIR__ . '/../roster.php';

function audit_admin_user_action(PDO $pdo, int $adminId, ?int $targetUserId, string $action, array $details = []): void
{
    $pdo->prepare('INSERT INTO admin_audit_logs (admin_id, target_user_id, action, details) VALUES (?, ?, ?, ?)')
        ->execute([$adminId, $targetUserId, $action, json_encode($details, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE)]);
}

function list_terms(PDO $pdo): array
{
    return array_map(static fn ($t) => [
        'term_id' => (int)$t['term_id'], 'school_year' => $t['school_year'], 'semester' => $t['semester'],
        'status' => $t['status'], 'is_current' => (bool)$t['is_current'],
    ], $pdo->query("SELECT term_id, school_year, semester, status, is_current FROM academic_terms
                    ORDER BY school_year DESC, FIELD(semester, 'Summer', '2nd Semester', '1st Semester')")->fetchAll());
}

function list_sections(PDO $pdo, ?int $programId = null, bool $activeOnly = false): array
{
    $sql = 'SELECT s.section_id, s.program_id, p.code AS program_code, s.year_level, s.name FROM sections s JOIN programs p ON p.program_id = s.program_id';
    $where = [];
    $args = [];
    if ($programId) {
        $where[] = 's.program_id = ?';
        $args[] = $programId;
    }
    if ($activeOnly) {
        $where[] = 'p.is_active = 1';
    }
    $stmt = $pdo->prepare($sql . ($where ? ' WHERE ' . implode(' AND ', $where) : '') . ' ORDER BY p.code, s.year_level, s.name');
    $stmt->execute($args);
    return array_map(static fn ($s) => [
        'section_id' => (int)$s['section_id'], 'program_id' => (int)$s['program_id'], 'program_code' => $s['program_code'],
        'year_level' => (int)$s['year_level'], 'name' => $s['name'], 'label' => section_label($s['program_code'], $s['year_level'], $s['name']),
    ], $stmt->fetchAll());
}

function list_programs(PDO $pdo, bool $activeOnly = false): array
{
    return array_map(static fn ($p) => ['program_id' => (int)$p['program_id'], 'code' => $p['code'], 'name' => $p['name'], 'is_active' => (bool)$p['is_active']],
        $pdo->query('SELECT program_id, code, name, is_active FROM programs' . ($activeOnly ? ' WHERE is_active = 1' : '') . ' ORDER BY code')->fetchAll());
}

/** True when MySQL refused a change because rows still depend on it (FK RESTRICT or a guard trigger). */
function is_integrity_refusal(PDOException $e): bool
{
    return in_array((int)($e->errorInfo[1] ?? 0), [1451, 1452, 3819, 1644], true) || $e->getCode() === '45000';
}

function handle_admin_routes(string $method, string $path): bool
{
    $pdo = db();

    // ---- Public reads (sign-up and forms) -------------------------------------------------------
    // GET /api/academic-structure: active programs, their sections and the current term.
    if ($method === 'GET' && $path === '/api/academic-structure') {
        json_response(['programs' => list_programs($pdo, true), 'sections' => list_sections($pdo, null, true), 'current_term' => current_term($pdo)]);
    }

    // GET /api/terms (any signed-in user): every term, newest first.
    if ($method === 'GET' && $path === '/api/terms') {
        require_auth();
        json_response(['terms' => list_terms($pdo), 'current_term' => current_term($pdo)]);
    }

    if (!str_starts_with($path, '/api/admin')) {
        return false;
    }
    $admin = require_admin();
    $adminId = (int)$admin['user_id'];

    // GET /api/admin/overview: account and classroom counts plus the audit log. No classroom content.
    if ($method === 'GET' && $path === '/api/admin/overview') {
        $count = static fn (string $sql) => (int)$pdo->query($sql)->fetchColumn();
        json_response([
            'students'   => $count("SELECT COUNT(*) FROM users WHERE role = 'student' AND status = 'active'"),
            'professors' => $count("SELECT COUNT(*) FROM users WHERE role = 'professor' AND status = 'active'"),
            'admins'     => $count("SELECT COUNT(*) FROM users WHERE role = 'admin' AND status = 'active'"),
            'inactive'   => $count("SELECT COUNT(*) FROM users WHERE status = 'inactive'"),
            'classrooms' => $count('SELECT COUNT(*) FROM rooms WHERE is_archived = 0'),
            'current_term' => current_term($pdo),
            'logs' => $pdo->query('SELECT l.log_id, l.action, l.details, l.created_at, l.target_user_id, CONCAT(u.first_name, " ", u.last_name) AS actor
                                   FROM admin_audit_logs l LEFT JOIN users u ON u.user_id = l.admin_id ORDER BY l.log_id DESC LIMIT 200')->fetchAll(),
        ]);
    }

    // ---- Programs -----------------------------------------------------------------------------------
    if ($method === 'GET' && $path === '/api/admin/programs') {
        json_response(['programs' => list_programs($pdo)]);
    }
    if ($method === 'POST' && $path === '/api/admin/programs') {
        $b = read_json();
        $code = strtoupper(trim((string)($b['code'] ?? '')));
        $name = trim((string)($b['name'] ?? ''));
        if (!preg_match('/^[A-Z0-9-]{2,20}$/', $code) || $name === '' || mb_strlen($name) > 160) {
            json_error('Enter a program code (2-20 letters, digits or dashes) and a name (up to 160 characters)');
        }
        try {
            $pdo->prepare('INSERT INTO programs (code, name) VALUES (?, ?)')->execute([$code, $name]);
        } catch (PDOException $e) {
            json_error('A program with that code already exists', 409);
        }
        audit_admin_user_action($pdo, $adminId, null, 'program_created', ['code' => $code]);
        json_response(['program' => ['program_id' => (int)$pdo->lastInsertId(), 'code' => $code, 'name' => $name, 'is_active' => true]], 201);
    }
    if ($method === 'PUT' && preg_match('#^/api/admin/programs/(\d+)$#', $path, $m)) {
        $b = read_json();
        $cur = $pdo->prepare('SELECT * FROM programs WHERE program_id = ?');
        $cur->execute([(int)$m[1]]);
        $p = $cur->fetch() ?: json_error('Program not found', 404);
        $name = array_key_exists('name', $b) ? trim((string)$b['name']) : $p['name'];
        $active = array_key_exists('is_active', $b) ? (int)(bool)$b['is_active'] : (int)$p['is_active'];
        if ($name === '' || mb_strlen($name) > 160) {
            json_error('Program name is required (up to 160 characters)');
        }
        $pdo->prepare('UPDATE programs SET name = ?, is_active = ? WHERE program_id = ?')->execute([$name, $active, (int)$m[1]]);
        audit_admin_user_action($pdo, $adminId, null, 'program_updated', ['code' => $p['code'], 'is_active' => (bool)$active]);
        json_response(['program' => ['program_id' => (int)$m[1], 'code' => $p['code'], 'name' => $name, 'is_active' => (bool)$active]]);
    }

    // ---- Sections -----------------------------------------------------------------------------------
    if ($method === 'GET' && $path === '/api/admin/sections') {
        json_response(['sections' => list_sections($pdo, (int)($_GET['program_id'] ?? 0) ?: null)]);
    }
    if ($method === 'POST' && $path === '/api/admin/sections') {
        $b = read_json();
        $programId = (int)($b['program_id'] ?? 0);
        $year = (int)($b['year_level'] ?? 0);
        $name = strtoupper(trim((string)($b['name'] ?? '')));
        if ($programId <= 0 || $year < 1 || $year > 5 || !preg_match('/^[A-Z0-9 -]{1,20}$/', $name)) {
            json_error('Choose a program, a year level from 1 to 5, and a section name (up to 20 letters or digits)');
        }
        try {
            $pdo->prepare('INSERT INTO sections (program_id, year_level, name) VALUES (?, ?, ?)')->execute([$programId, $year, $name]);
        } catch (PDOException $e) {
            json_error((int)($e->errorInfo[1] ?? 0) === 1062 ? 'That section already exists' : 'Program not found', (int)($e->errorInfo[1] ?? 0) === 1062 ? 409 : 400);
        }
        $id = (int)$pdo->lastInsertId();
        audit_admin_user_action($pdo, $adminId, null, 'section_created', ['section_id' => $id]);
        json_response(['section' => array_values(array_filter(list_sections($pdo, $programId), static fn ($s) => $s['section_id'] === $id))[0]], 201);
    }
    if ($method === 'DELETE' && preg_match('#^/api/admin/sections/(\d+)$#', $path, $m)) {
        try {
            $del = $pdo->prepare('DELETE FROM sections WHERE section_id = ?');
            $del->execute([(int)$m[1]]);
        } catch (PDOException $e) {
            json_error('This section is used by classes or student records, so it is kept as history.', 409);
        }
        $del->rowCount() || json_error('Section not found', 404);
        audit_admin_user_action($pdo, $adminId, null, 'section_deleted', ['section_id' => (int)$m[1]]);
        json_response(['success' => true]);
    }

    // ---- Academic terms -------------------------------------------------------------------------------
    if ($method === 'GET' && $path === '/api/admin/terms') {
        json_response(['terms' => list_terms($pdo), 'current_term' => current_term($pdo)]);
    }
    if ($method === 'POST' && $path === '/api/admin/terms') {
        $b = read_json();
        $sy = trim((string)($b['school_year'] ?? ''));
        $sem = (string)($b['semester'] ?? '');
        if (!preg_match('/^(\d{4})-(\d{4})$/', $sy, $mm) || (int)$mm[2] !== (int)$mm[1] + 1 || !in_array($sem, SEMESTERS, true)) {
            json_error('Enter a school year like 2026-2027 and choose a semester');
        }
        try {
            $pdo->prepare('INSERT INTO academic_terms (school_year, semester) VALUES (?, ?)')->execute([$sy, $sem]);
        } catch (PDOException $e) {
            json_error('That term already exists', 409);
        }
        $id = (int)$pdo->lastInsertId();
        if (!empty($b['make_current'])) {
            $pdo->beginTransaction();
            $pdo->exec('UPDATE academic_terms SET is_current = 0 WHERE is_current = 1');
            $pdo->prepare('UPDATE academic_terms SET is_current = 1 WHERE term_id = ?')->execute([$id]);
            $pdo->commit();
        }
        audit_admin_user_action($pdo, $adminId, null, 'term_created', ['school_year' => $sy, 'semester' => $sem]);
        json_response(['terms' => list_terms($pdo), 'current_term' => current_term($pdo)], 201);
    }
    // POST /api/admin/terms/:id/current: make an open term the current one.
    if ($method === 'POST' && preg_match('#^/api/admin/terms/(\d+)/current$#', $path, $m)) {
        $st = $pdo->prepare('SELECT status FROM academic_terms WHERE term_id = ?');
        $st->execute([(int)$m[1]]);
        $status = $st->fetchColumn();
        $status === false && json_error('Term not found', 404);
        $status === 'closed' && json_error('A closed term cannot become current', 409);
        $pdo->beginTransaction();
        $pdo->exec('UPDATE academic_terms SET is_current = 0 WHERE is_current = 1');
        $pdo->prepare('UPDATE academic_terms SET is_current = 1 WHERE term_id = ?')->execute([(int)$m[1]]);
        $pdo->commit();
        audit_admin_user_action($pdo, $adminId, null, 'term_set_current', ['term_id' => (int)$m[1]]);
        json_response(['terms' => list_terms($pdo), 'current_term' => current_term($pdo)]);
    }
    // POST /api/admin/terms/:id/close: freezes the term's academic records. Irreversible.
    if ($method === 'POST' && preg_match('#^/api/admin/terms/(\d+)/close$#', $path, $m)) {
        $st = $pdo->prepare('SELECT is_current, status FROM academic_terms WHERE term_id = ?');
        $st->execute([(int)$m[1]]);
        $t = $st->fetch() ?: json_error('Term not found', 404);
        (int)$t['is_current'] === 1 && json_error('Make another term current before closing this one', 409);
        if ($t['status'] !== 'closed') {
            $pdo->prepare("UPDATE academic_terms SET status = 'closed' WHERE term_id = ?")->execute([(int)$m[1]]);
            audit_admin_user_action($pdo, $adminId, null, 'term_closed', ['term_id' => (int)$m[1]]);
        }
        json_response(['terms' => list_terms($pdo), 'current_term' => current_term($pdo)]);
    }

    // ---- Accounts -----------------------------------------------------------------------------------
    if ($method === 'GET' && $path === '/api/admin/users') {
        $rows = $pdo->query('SELECT u.*, ' . CURRENT_SECTION_COLUMNS . ' FROM users u ' . current_section_join('u') . ' ORDER BY u.user_id DESC')->fetchAll();
        json_response(['users' => array_map('format_user_session', $rows)]);
    }

    // GET /api/admin/users/:id/records: a student's section in every term (history).
    if ($method === 'GET' && preg_match('#^/api/admin/users/(\d+)/records$#', $path, $m)) {
        $st = $pdo->prepare('SELECT r.record_id, t.term_id, t.school_year, t.semester, t.status AS term_status, s.section_id, s.name, s.year_level, p.code AS program_code
                             FROM student_academic_records r JOIN academic_terms t ON t.term_id = r.term_id
                             JOIN section_offerings o ON o.offering_id = r.offering_id JOIN sections s ON s.section_id = o.section_id
                             JOIN programs p ON p.program_id = s.program_id WHERE r.student_id = ? ORDER BY t.school_year DESC, t.semester DESC');
        $st->execute([(int)$m[1]]);
        json_response(['records' => array_map(static fn ($r) => $r + ['label' => section_label($r['program_code'], $r['year_level'], $r['name'])], $st->fetchAll())]);
    }

    // POST /api/admin/users: create a professor, admin or student with a temporary password.
    if ($method === 'POST' && $path === '/api/admin/users') {
        $b = read_json();
        $role = (string)($b['role'] ?? 'professor');
        if (!in_array($role, ['admin', 'professor'], true)) {
            json_error('Student accounts are created by professors through classroom rosters.', 403);
        }
        $temporary = temporary_password();
        try {
            $pdo->beginTransaction();
            $user = register_user([
                'first_name' => $b['first_name'] ?? '', 'middle_name' => $b['middle_name'] ?? null, 'last_name' => $b['last_name'] ?? '',
                'email' => $b['email'] ?? '', 'password' => $temporary, 'role' => $role, 'student_number' => $b['student_number'] ?? null,
                'section_id' => $b['section_id'] ?? null, 'is_verified' => true, 'temporary' => true,
            ], $pdo);
            $pdo->commit();
        } catch (InvalidArgumentException $e) {
            $pdo->rollBack();
            json_error($e->getMessage());
        } catch (RuntimeException $e) {
            $pdo->inTransaction() && $pdo->rollBack();
            json_error('A user with this email address already exists', 409);
        }
        audit_admin_user_action($pdo, $adminId, $user['user_id'], 'user_created', ['email' => $user['email'], 'role' => $role]);
        json_response(['user' => $user, 'temporary_password' => $temporary], 201);
    }

    // PUT /api/admin/users/:id: administrator/professor profile details and role (only without history).
    if ($method === 'PUT' && preg_match('#^/api/admin/users/(\d+)$#', $path, $m)) {
        $targetId = (int)$m[1];
        $b = read_json();
        $user = load_user($pdo, 'u.user_id = ?', [$targetId]) ?? json_error('User not found', 404);
        if ($user['role'] === 'student' || (($b['role'] ?? $user['role']) === 'student')) {
            json_error('Student profile and classroom membership are managed by professors.', 403);
        }
        $first = array_key_exists('first_name', $b) ? trim((string)$b['first_name']) : $user['first_name'];
        $middle = array_key_exists('middle_name', $b) ? (trim((string)$b['middle_name']) ?: null) : $user['middle_name'];
        $last = array_key_exists('last_name', $b) ? trim((string)$b['last_name']) : $user['last_name'];
        $email = array_key_exists('email', $b) ? strtolower(trim((string)$b['email'])) : $user['email'];
        $role = array_key_exists('role', $b) ? (string)$b['role'] : $user['role'];
        if ($first === '' || $last === '' || !filter_var($email, FILTER_VALIDATE_EMAIL) || !in_array($role, ['admin', 'professor'], true)
            || mb_strlen($first) > 60 || mb_strlen($last) > 60 || mb_strlen((string)$middle) > 60) {
            json_error('First name, last name (up to 60 characters), a valid email and a valid role are required');
        }
        if ($targetId === $adminId && $role !== 'admin') {
            json_error('You cannot remove your own administrator access.');
        }
        try {
            $pdo->beginTransaction();
            $pdo->prepare('UPDATE users SET first_name = ?, middle_name = ?, last_name = ?, email = ?, role = ? WHERE user_id = ?')
                ->execute([$first, $middle, $last, $email, $role, $targetId]);
            $pdo->commit();
        } catch (InvalidArgumentException $e) {
            $pdo->rollBack();
            json_error($e->getMessage());
        } catch (PDOException $e) {
            $pdo->rollBack();
            if ((int)($e->errorInfo[1] ?? 0) === 1062) {
                json_error('Email address is already used by another account', 409);
            }
            if (is_integrity_refusal($e)) {
                json_error('This account owns classes, enrollments or submissions, so its role cannot change. Create a separate account instead.', 409);
            }
            throw $e;
        }
        $changes = [];
        foreach (['first_name' => $first, 'middle_name' => $middle, 'last_name' => $last, 'email' => $email, 'role' => $role] as $k => $v) {
            if ($user[$k] !== $v) {
                $changes[$k] = ['from' => $user[$k], 'to' => $v];
            }
        }
        audit_admin_user_action($pdo, $adminId, $targetId, 'user_updated', $changes);
        json_response(['user' => format_user_session(load_user($pdo, 'u.user_id = ?', [$targetId]))]);
    }

    // POST /api/admin/users/import: { users: [{first_name, last_name, email, role?, student_number?, section_id?}] }
    if ($method === 'POST' && $path === '/api/admin/users/import') {
        $rows = read_json()['users'] ?? null;
        if (!is_array($rows) || $rows === [] || count($rows) > 1000) {
            json_error('Send between 1 and 1000 rows in "users"');
        }
        $result = import_accounts($pdo, $rows, ['professor', 'admin']);
        audit_admin_user_action($pdo, $adminId, null, 'bulk_user_import', ['created' => count($result['created']), 'skipped' => count($result['skipped'])]);
        json_response($result, 201);
    }

    // POST /api/admin/users/:id/status { status: active|inactive }
    if ($method === 'POST' && preg_match('#^/api/admin/users/(\d+)/status$#', $path, $m)) {
        $targetId = (int)$m[1];
        $new = read_json()['status'] ?? '';
        if (!in_array($new, ['active', 'inactive'], true)) {
            json_error('Status must be either active or inactive.');
        }
        if ($targetId === $adminId && $new === 'inactive') {
            json_error('You cannot deactivate your own administrator account.', 400);
        }
        $st = $pdo->prepare('SELECT email, status, role FROM users WHERE user_id = ?');
        $st->execute([$targetId]);
        $target = $st->fetch() ?: json_error('User not found', 404);
        if ($target['status'] !== $new) {
            $pdo->prepare('UPDATE users SET status = ? WHERE user_id = ?')->execute([$new, $targetId]);
            audit_admin_user_action($pdo, $adminId, $targetId, $new === 'inactive' ? 'user_deactivated' : 'user_reactivated',
                ['email' => $target['email'], 'previous_status' => $target['status'], 'new_status' => $new]);
        }
        json_response(['success' => true, 'user_id' => $targetId, 'status' => $new, 'changed' => $target['status'] !== $new]);
    }

    // POST /api/admin/users/:id/reset-password: issues a temporary password that must be changed at sign-in.
    if ($method === 'POST' && preg_match('#^/api/admin/users/(\d+)/reset-password$#', $path, $m)) {
        $targetId = (int)$m[1];
        $temporary = temporary_password();
        $upd = $pdo->prepare('UPDATE users SET password_hash = ?, must_change_password = 1, failed_login_attempts = 0, locked_until = NULL WHERE user_id = ?');
        $upd->execute([password_hash($temporary, PASSWORD_DEFAULT), $targetId]);
        $upd->rowCount() || json_error('User not found', 404);
        audit_admin_user_action($pdo, $adminId, $targetId, 'user_password_reset');
        json_response(['success' => true, 'temporary_password' => $temporary]);
    }

    // DELETE /api/admin/users/:id: only accounts without classes, enrollments or submissions.
    if ($method === 'DELETE' && preg_match('#^/api/admin/users/(\d+)$#', $path, $m)) {
        $targetId = (int)$m[1];
        if ($targetId === $adminId) {
            json_error('You cannot delete your own account.');
        }
        $st = $pdo->prepare('SELECT email, role FROM users WHERE user_id = ?');
        $st->execute([$targetId]);
        $target = $st->fetch() ?: json_error('User not found', 404);
        if ($target['role'] === 'student') {
            json_error('Student accounts cannot be deleted here. Professors remove students from their classrooms.', 403);
        }
        try {
            $pdo->beginTransaction();
            // Records of open terms go with the account; closed-term records keep it (trigger refuses).
            $pdo->prepare('DELETE FROM student_academic_records WHERE student_id = ?')->execute([$targetId]);
            $pdo->prepare("DELETE FROM enrollments WHERE student_id = ? AND status IN ('pending','rejected')")->execute([$targetId]);
            $pdo->prepare('DELETE FROM users WHERE user_id = ?')->execute([$targetId]);
            audit_admin_user_action($pdo, $adminId, $targetId, 'user_deleted', ['email' => $target['email'], 'role' => $target['role']]);
            $pdo->commit();
        } catch (PDOException $e) {
            $pdo->rollBack();
            if (is_integrity_refusal($e)) {
                json_error('This account has class, submission or academic history. Deactivate it instead.', 409);
            }
            throw $e;
        }
        json_response(['success' => true]);
    }

    json_error('Not found', 404);
}
