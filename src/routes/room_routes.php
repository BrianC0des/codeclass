<?php
declare(strict_types=1);

/**
 * Classrooms (table `rooms`). A classroom belongs to one professor and targets one section offering.
 * Students join with a code and wait for the professor's approval (enrollment status
 * pending -> active | rejected; active <-> removed (disabled). Admins have no access here.
 */

require_once __DIR__ . '/../db.php';
require_once __DIR__ . '/../response.php';
require_once __DIR__ . '/../auth.php';
require_once __DIR__ . '/../grader.php';
require_once __DIR__ . '/../challenge_access.php';
require_once __DIR__ . '/../roster.php';

function generate_join_code(PDO $pdo): string
{
    $chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
    $len = strlen($chars);
    for ($attempt = 0; $attempt < 100; $attempt++) {
        $code = '';
        $bytes = random_bytes(6);
        for ($i = 0; $i < 6; $i++) {
            $code .= $chars[ord($bytes[$i]) % $len];
        }
        $check = $pdo->prepare('SELECT room_id FROM rooms WHERE join_code = ? LIMIT 1');
        $check->execute([$code]);
        if (!$check->fetch()) {
            return $code;
        }
    }
    throw new RuntimeException('Failed to generate unique join code');
}

function room_posts(PDO $pdo, int $roomId): array
{
    $stmt = $pdo->prepare('
        SELECT p.post_id, p.body, p.created_at, CONCAT(u.first_name, " ", u.last_name) AS author
        FROM room_posts p JOIN users u ON u.user_id = p.author_id
        WHERE p.room_id = ? ORDER BY p.post_id DESC LIMIT 100
    ');
    $stmt->execute([$roomId]);
    return $stmt->fetchAll();
}

const ROOM_SELECT = 'SELECT r.room_id, r.name, r.subject_code, r.join_code, r.is_archived, r.archived_at, r.professor_id, r.offering_id,
        s.section_id, s.name AS section_name, s.year_level, p.code AS program_code,
        t.term_id, t.school_year, t.semester, t.status AS term_status,
        CONCAT(u.first_name, " ", u.last_name) AS professor_name
    FROM rooms r
    JOIN section_offerings o ON o.offering_id = r.offering_id
    JOIN sections s ON s.section_id = o.section_id
    JOIN programs p ON p.program_id = s.program_id
    JOIN academic_terms t ON t.term_id = o.term_id
    JOIN users u ON u.user_id = r.professor_id';

/** API shape of a classroom. The join code is only included for its professor. */
function format_room(array $r, bool $withJoinCode): array
{
    $out = [
        'room_id' => (int)$r['room_id'], 'name' => $r['name'], 'subject_code' => $r['subject_code'],
        'is_archived' => (bool)$r['is_archived'], 'archived_at' => $r['archived_at'],
        'professor_id' => (int)$r['professor_id'], 'professor_name' => $r['professor_name'],
        'section' => ['section_id' => (int)$r['section_id'], 'program_code' => $r['program_code'], 'year_level' => (int)$r['year_level'],
            'name' => $r['section_name'], 'label' => section_label($r['program_code'], $r['year_level'], $r['section_name'])],
        'term' => ['term_id' => (int)$r['term_id'], 'school_year' => $r['school_year'], 'semester' => $r['semester'], 'status' => $r['term_status']],
    ];
    if ($withJoinCode) {
        $out['join_code'] = $r['join_code'];
    }
    foreach (['student_count', 'pending_count', 'challenge_count'] as $k) {
        isset($r[$k]) && $out[$k] = (int)$r[$k];
    }
    if (array_key_exists('enrollment_status', $r)) {
        $out['enrollment_status'] = $r['enrollment_status'];
    }
    return $out;
}

function load_room(PDO $pdo, int $roomId): array
{
    $st = $pdo->prepare(ROOM_SELECT . ' WHERE r.room_id = ?');
    $st->execute([$roomId]);
    return $st->fetch() ?: json_error('Class not found', 404);
}

/** The classroom, if the signed-in professor owns it; 403/404 otherwise. */
function managed_room(PDO $pdo, array $user, int $roomId): array
{
    $room = load_room($pdo, $roomId);
    if (!is_room_manager($user, $room)) {
        json_error('Forbidden. You do not manage this class.', 403);
    }
    return $room;
}

function enrollment_status(PDO $pdo, int $roomId, int $studentId): ?string
{
    $st = $pdo->prepare('SELECT status FROM enrollments WHERE room_id = ? AND student_id = ?');
    $st->execute([$roomId, $studentId]);
    $s = $st->fetchColumn();
    return $s === false ? null : $s;
}

/** Resolves {section_id, term_id?} from a request into an offering id (term defaults to the current one). */
function offering_from_body(PDO $pdo, array $body): int
{
    $sectionId = (int)($body['section_id'] ?? 0);
    $termId = (int)($body['term_id'] ?? 0) ?: (current_term($pdo)['term_id'] ?? 0);
    if ($sectionId <= 0 || $termId <= 0) {
        json_error('Choose a section and an academic term (ask the administrator to set the current term).');
    }
    try {
        return ensure_offering($pdo, $sectionId, $termId);
    } catch (InvalidArgumentException $e) {
        json_error($e->getMessage());
    }
}

function handle_room_routes(string $method, string $path): bool
{
    $pdo = db();

    // GET /api/rooms[?term_id=N&archived=0|1]: professors see their classes, students the classes they joined.
    if ($method === 'GET' && $path === '/api/rooms') {
        $user = require_role('professor', 'student');
        $where = [];
        $args = [];
        if (!empty($_GET['term_id'])) {
            $where[] = 't.term_id = ?';
            $args[] = (int)$_GET['term_id'];
        }
        if (isset($_GET['archived']) && $_GET['archived'] !== '') {
            $where[] = 'r.is_archived = ?';
            $args[] = (int)(bool)$_GET['archived'];
        }
        if ($user['role'] === 'professor') {
            $sql = str_replace('SELECT r.room_id', "SELECT (SELECT COUNT(*) FROM enrollments e WHERE e.room_id = r.room_id AND e.status = 'active') AS student_count,
                (SELECT COUNT(*) FROM enrollments e WHERE e.room_id = r.room_id AND e.status = 'pending') AS pending_count,
                (SELECT COUNT(*) FROM challenges c WHERE c.room_id = r.room_id) AS challenge_count, r.room_id", ROOM_SELECT) . ' WHERE r.professor_id = ?';
            array_unshift($args, (int)$user['user_id']);
        } else {
            $sql = str_replace('SELECT r.room_id', 'SELECT en.status AS enrollment_status,
                (SELECT COUNT(*) FROM challenges c WHERE c.room_id = r.room_id) AS challenge_count, r.room_id', ROOM_SELECT)
                . ' JOIN enrollments en ON en.room_id = r.room_id AND en.student_id = ? WHERE en.status IN ("pending", "active")';
            array_unshift($args, (int)$user['user_id']);
        }
        $st = $pdo->prepare($sql . ($where ? ' AND ' . implode(' AND ', $where) : '') . ' ORDER BY t.school_year DESC, r.room_id DESC');
        $st->execute($args);
        json_response(['rooms' => array_map(static fn ($r) => format_room($r, $user['role'] === 'professor'), $st->fetchAll())]);
    }

    // POST /api/rooms { name, subject_code, section_id, term_id? }
    if ($method === 'POST' && $path === '/api/rooms') {
        $user = require_professor();
        $body = read_json();
        $name = trim((string)($body['name'] ?? ''));
        $subject = trim((string)($body['subject_code'] ?? ''));
        if ($name === '' || mb_strlen($name) > 120 || $subject === '' || mb_strlen($subject) > 40) {
            json_error('Class name (up to 120 characters) and subject code (up to 40) are required');
        }
        $offeringId = offering_from_body($pdo, $body);
        $pdo->prepare('INSERT INTO rooms (professor_id, offering_id, name, subject_code, join_code) VALUES (?, ?, ?, ?, ?)')
            ->execute([(int)$user['user_id'], $offeringId, $name, $subject, generate_join_code($pdo)]);
        json_response(['room' => format_room(load_room($pdo, (int)$pdo->lastInsertId()), true)], 201);
    }

    // PUT /api/rooms/:id { name?, subject_code?, section_id?, term_id? }. The section/term is fixed once students or challenges exist.
    if ($method === 'PUT' && preg_match('#^/api/rooms/(\d+)$#', $path, $m)) {
        $user = require_professor();
        $room = managed_room($pdo, $user, (int)$m[1]);
        $body = read_json();
        $name = array_key_exists('name', $body) ? trim((string)$body['name']) : $room['name'];
        $subject = array_key_exists('subject_code', $body) ? trim((string)$body['subject_code']) : $room['subject_code'];
        if ($name === '' || mb_strlen($name) > 120 || $subject === '' || mb_strlen($subject) > 40) {
            json_error('Class name (up to 120 characters) and subject code (up to 40) are required');
        }
        $offeringId = isset($body['section_id']) || isset($body['term_id'])
            ? offering_from_body($pdo, $body + ['section_id' => $room['section_id'], 'term_id' => $room['term_id']])
            : (int)$room['offering_id'];
        try {
            $pdo->prepare('UPDATE rooms SET name = ?, subject_code = ?, offering_id = ? WHERE room_id = ?')->execute([$name, $subject, $offeringId, (int)$m[1]]);
        } catch (PDOException $e) {
            json_error('The section and term cannot change after students or challenges exist.', 409);
        }
        json_response(['room' => format_room(load_room($pdo, (int)$m[1]), true)]);
    }

    // POST /api/rooms/join { join_code }: creates (or renews) a pending enrollment request.
    if ($method === 'POST' && $path === '/api/rooms/join') {
        $user = require_student();
        // Codes get copied off a board: ignore spaces, dashes and letter case.
        $code = strtoupper((string)preg_replace('/[^A-Za-z0-9]/', '', (string)(read_json()['join_code'] ?? '')));
        if ($code === '' || strlen($code) > 16) {
            json_error('Please enter a join code');
        }
        $st = $pdo->prepare('SELECT room_id FROM rooms WHERE join_code = ?');
        $st->execute([$code]);
        $roomId = (int)($st->fetchColumn() ?: json_error('No class uses that code. Check it with your professor.', 404));
        $room = load_room($pdo, $roomId);
        if ($room['is_archived']) {
            json_error('This class is archived and no longer accepts students.', 403);
        }
        $current = enrollment_status($pdo, $roomId, (int)$user['user_id']);
        if ($current === null) {
            $pdo->prepare('INSERT INTO enrollments (room_id, student_id) VALUES (?, ?)')->execute([$roomId, (int)$user['user_id']]);
        } elseif ($current === 'rejected') {
            $pdo->prepare("UPDATE enrollments SET status = 'pending', decided_at = NULL, requested_at = NOW() WHERE room_id = ? AND student_id = ?")
                ->execute([$roomId, (int)$user['user_id']]);
        }
        $status = enrollment_status($pdo, $roomId, (int)$user['user_id']);
        json_response(['room' => format_room($room + ['enrollment_status' => $status], false), 'enrollment_status' => $status], $current === null ? 201 : 200);
    }

    // GET /api/rooms/:id
    if ($method === 'GET' && preg_match('#^/api/rooms/(\d+)$#', $path, $m)) {
        $user = require_role('professor', 'student');
        $roomId = (int)$m[1];
        $room = load_room($pdo, $roomId);

        if ($user['role'] === 'student') {
            $status = enrollment_status($pdo, $roomId, (int)$user['user_id']);
            if ($status === null) {
                json_error('You are not enrolled in this class', 403);
            }
            if ($status !== 'active') {
                // Pending, rejected or disabled: the class card only, no content.
                json_response(['room' => format_room($room + ['enrollment_status' => $status], false), 'enrollment_status' => $status,
                    'challenges' => [], 'students' => [], 'posts' => []]);
            }
            $chal = $pdo->prepare('
                SELECT c.challenge_id, c.title, c.language, c.difficulty, c.deadline, c.starts_at,
                       s.submission_id, s.status, s.auto_score, s.manual_score, s.final_score, rv.feedback
                FROM challenges c
                LEFT JOIN submissions s ON s.challenge_id = c.challenge_id AND s.student_id = ?
                LEFT JOIN reviews rv ON rv.submission_id = s.submission_id
                WHERE c.room_id = ? ORDER BY c.deadline ASC');
            $chal->execute([(int)$user['user_id'], $roomId]);
            $mates = $pdo->prepare("SELECT u.user_id, u.first_name, u.middle_name, u.last_name FROM enrollments e JOIN users u ON u.user_id = e.student_id
                                    WHERE e.room_id = ? AND e.status = 'active' ORDER BY u.last_name, u.first_name");
            $mates->execute([$roomId]);
            json_response(['room' => format_room($room + ['enrollment_status' => 'active'], false), 'enrollment_status' => 'active',
                'challenges' => $chal->fetchAll(), 'students' => $mates->fetchAll(), 'posts' => room_posts($pdo, $roomId)]);
        }

        if (!is_room_manager($user, $room)) {
            json_error('Forbidden. You do not manage this class.', 403);
        }
        $chal = $pdo->prepare('
            SELECT c.challenge_id, c.title, c.language, c.difficulty, c.deadline, c.starts_at,
                   (SELECT COUNT(*) FROM test_cases tc WHERE tc.challenge_id = c.challenge_id) AS test_case_count,
                   (SELECT COUNT(*) FROM submissions s WHERE s.challenge_id = c.challenge_id AND s.status <> "in_progress") AS submission_count
            FROM challenges c WHERE c.room_id = ? ORDER BY c.deadline DESC');
        $chal->execute([$roomId]);
        $students = $pdo->prepare("
            SELECT u.user_id, u.first_name, u.middle_name, u.last_name, u.email, u.student_number, e.enrollment_id, e.status AS enrollment_status,
                (SELECT COUNT(*) FROM submissions s JOIN challenges c ON c.challenge_id = s.challenge_id
                 WHERE c.room_id = e.room_id AND s.student_id = u.user_id AND s.status <> 'in_progress') AS completed_count,
                (SELECT ROUND(AVG(s.final_score), 1) FROM submissions s JOIN challenges c ON c.challenge_id = s.challenge_id
                 WHERE c.room_id = e.room_id AND s.student_id = u.user_id AND s.status = 'reviewed') AS avg_score
            FROM enrollments e JOIN users u ON u.user_id = e.student_id
            WHERE e.room_id = ? AND e.status IN ('active', 'removed') ORDER BY e.status, u.last_name, u.first_name");
        $students->execute([$roomId]);
        $pending = $pdo->prepare("SELECT COUNT(*) FROM enrollments WHERE room_id = ? AND status = 'pending'");
        $pending->execute([$roomId]);
        json_response(['room' => format_room($room + ['pending_count' => (int)$pending->fetchColumn()], true),
            'challenges' => $chal->fetchAll(), 'students' => $students->fetchAll(), 'posts' => room_posts($pdo, $roomId)]);
    }

    // GET /api/rooms/:id/enrollments[?status=pending|active|rejected|removed]
    if ($method === 'GET' && preg_match('#^/api/rooms/(\d+)/enrollments$#', $path, $m)) {
        $user = require_professor();
        managed_room($pdo, $user, (int)$m[1]);
        $status = (string)($_GET['status'] ?? '');
        $valid = ['pending', 'active', 'rejected', 'removed'];
        $sql = 'SELECT e.enrollment_id, e.status, e.requested_at, e.decided_at, u.user_id, u.first_name, u.middle_name, u.last_name, u.email,
                       u.student_number, ' . CURRENT_SECTION_COLUMNS . '
                FROM enrollments e JOIN users u ON u.user_id = e.student_id ' . current_section_join('u') . ' WHERE e.room_id = ?';
        $args = [(int)$m[1]];
        if ($status !== '') {
            in_array($status, $valid, true) || json_error('Unknown enrollment status');
            $sql .= ' AND e.status = ?';
            $args[] = $status;
        }
        $st = $pdo->prepare($sql . " ORDER BY FIELD(e.status, 'pending', 'active', 'rejected', 'removed'), u.last_name, u.first_name");
        $st->execute($args);
        json_response(['enrollments' => array_map(static function ($r) {
            $r['section_label'] = section_label($r['program_code'], $r['year_level'], $r['section_name']);
            unset($r['section_id'], $r['program_code'], $r['year_level'], $r['section_name']);
            return $r;
        }, $st->fetchAll())]);
    }

    // POST /api/rooms/:id/enrollments/:enrollmentId { action: approve|reject|disable|enable }
    if ($method === 'POST' && preg_match('#^/api/rooms/(\d+)/enrollments/(\d+)$#', $path, $m)) {
        $user = require_professor();
        managed_room($pdo, $user, (int)$m[1]);
        $action = (string)(read_json()['action'] ?? '');
        $to = ['approve' => 'active', 'reject' => 'rejected', 'disable' => 'removed', 'enable' => 'active'][$action] ?? json_error('Action must be approve, reject, disable or enable');
        $from = match ($action) { 'disable' => 'active', 'enable' => 'removed', default => 'pending' };
        $upd = $pdo->prepare('UPDATE enrollments SET status = ?, decided_at = NOW() WHERE enrollment_id = ? AND room_id = ? AND status = ?');
        if ($action === 'enable') {
            // Existing schema permits removed -> pending -> active; keep both transitions atomic.
            $pdo->beginTransaction();
            try {
                $upd->execute(['pending', (int)$m[2], (int)$m[1], 'removed']);
                if ($upd->rowCount()) {
                    $upd->execute(['active', (int)$m[2], (int)$m[1], 'pending']);
                }
                if (!$upd->rowCount()) {
                    $pdo->rollBack();
                } else {
                    $pdo->commit();
                }
            } catch (Throwable $e) {
                if ($pdo->inTransaction()) $pdo->rollBack();
                throw $e;
            }
        } else {
            $upd->execute([$to, (int)$m[2], (int)$m[1], $from]);
        }
        if (!$upd->rowCount()) {
            $exists = $pdo->prepare('SELECT status FROM enrollments WHERE enrollment_id = ? AND room_id = ?');
            $exists->execute([(int)$m[2], (int)$m[1]]);
            $cur = $exists->fetchColumn();
            $cur === false ? json_error('Enrollment not found', 404) : json_error("This request is $cur and cannot be changed that way", 409);
        }
        json_response(['enrollment_id' => (int)$m[2], 'status' => $to]);
    }

    // POST /api/rooms/:id/roster/import { users: [...] }: creates missing student accounts (temporary passwords) and enrolls everyone.
    if ($method === 'POST' && preg_match('#^/api/rooms/(\d+)/roster/import$#', $path, $m)) {
        $user = require_professor();
        $room = managed_room($pdo, $user, (int)$m[1]);
        $room['is_archived'] && json_error('This class is archived.', 409);
        $rows = read_json()['users'] ?? null;
        if (!is_array($rows) || $rows === [] || count($rows) > 500) {
            json_error('Send between 1 and 500 students in "users"');
        }
        // Imported students without a section are placed in the class's own section for its term.
        $termOpen = $room['term_status'] === 'open' && (int)(current_term($pdo)['term_id'] ?? 0) === (int)$room['term_id'];
        $rows = array_map(static fn ($r) => is_array($r) ? $r + ['section_id' => $termOpen ? (int)$room['section_id'] : null, 'role' => 'student'] : $r, $rows);
        json_response(import_accounts($pdo, $rows, ['student'], (int)$m[1]), 201);
    }

    // GET /api/rooms/:id/roster/export: the class roster with each student's results (professor only).
    if ($method === 'GET' && preg_match('#^/api/rooms/(\d+)/roster/export$#', $path, $m)) {
        $user = require_professor();
        managed_room($pdo, $user, (int)$m[1]);
        $st = $pdo->prepare("
            SELECT u.student_number, u.last_name, u.first_name, u.middle_name, u.email, e.status AS enrollment_status,
                   (SELECT COUNT(*) FROM submissions s JOIN challenges c ON c.challenge_id = s.challenge_id
                    WHERE c.room_id = e.room_id AND s.student_id = u.user_id AND s.status <> 'in_progress') AS submitted,
                   (SELECT ROUND(AVG(s.final_score), 1) FROM submissions s JOIN challenges c ON c.challenge_id = s.challenge_id
                    WHERE c.room_id = e.room_id AND s.student_id = u.user_id AND s.status = 'reviewed') AS average_score
            FROM enrollments e JOIN users u ON u.user_id = e.student_id
            WHERE e.room_id = ? AND e.status IN ('active', 'removed') ORDER BY u.last_name, u.first_name");
        $st->execute([(int)$m[1]]);
        json_response(['columns' => ['student_number', 'last_name', 'first_name', 'middle_name', 'email', 'enrollment_status', 'submitted', 'average_score'],
            'rows' => $st->fetchAll()]);
    }

    // PUT /api/rooms/:id/archive { is_archived: true|false }
    if ($method === 'PUT' && preg_match('#^/api/rooms/(\d+)/archive$#', $path, $m)) {
        $user = require_professor();
        managed_room($pdo, $user, (int)$m[1]);
        $archived = !empty(read_json()['is_archived']);
        $pdo->prepare('UPDATE rooms SET is_archived = ?, archived_at = ' . ($archived ? 'COALESCE(archived_at, NOW())' : 'NULL') . ' WHERE room_id = ?')
            ->execute([(int)$archived, (int)$m[1]]);
        json_response(['room_id' => (int)$m[1], 'is_archived' => $archived]);
    }

    // DELETE /api/rooms/:id/leave: a student cancels a pending request or leaves (active -> removed; work is kept).
    if ($method === 'DELETE' && preg_match('#^/api/rooms/(\d+)/leave$#', $path, $m)) {
        $user = require_student();
        $status = enrollment_status($pdo, (int)$m[1], (int)$user['user_id']);
        if ($status === 'pending') {
            $pdo->prepare('DELETE FROM enrollments WHERE room_id = ? AND student_id = ? AND status = "pending"')->execute([(int)$m[1], (int)$user['user_id']]);
        } elseif ($status === 'active') {
            $pdo->prepare("UPDATE enrollments SET status = 'removed', decided_at = NOW() WHERE room_id = ? AND student_id = ?")->execute([(int)$m[1], (int)$user['user_id']]);
        } else {
            json_error('You are not enrolled in this class', 404);
        }
        json_response(['success' => true]);
    }

    // DELETE /api/rooms/:id: only a class without challenges or students; anything with history is archived instead.
    if ($method === 'DELETE' && preg_match('#^/api/rooms/(\d+)$#', $path, $m)) {
        $user = require_professor();
        managed_room($pdo, $user, (int)$m[1]);
        try {
            $pdo->beginTransaction();
            $pdo->prepare("DELETE FROM enrollments WHERE room_id = ? AND status <> 'active'")->execute([(int)$m[1]]);
            $pdo->prepare('DELETE FROM rooms WHERE room_id = ?')->execute([(int)$m[1]]);
            $pdo->commit();
        } catch (PDOException $e) {
            $pdo->rollBack();
            json_error('This class has challenges or students. Archive it instead so its grades are kept.', 409);
        }
        json_response(['success' => true]);
    }

    // POST /api/rooms/:id/challenges/import (PHASE 2: Bulk Challenge Import)
    if ($method === 'POST' && preg_match('#^/api/rooms/(\d+)/challenges/import$#', $path, $m)) {
        $user = require_role('professor');
        $roomId = (int)$m[1];
        $body = read_json();

        $roomStmt = $pdo->prepare('SELECT room_id, professor_id FROM rooms WHERE room_id = ? LIMIT 1');
        $roomStmt->execute([$roomId]);
        $room = $roomStmt->fetch();
        if (!$room) {
            json_error('Room not found', 404);
        }

        if (!is_room_manager($user, $room)) {
            json_error('Forbidden. You do not manage this room.', 403);
        }

        $challenges = $body['challenges'] ?? null;
        if (!is_array($challenges) || count($challenges) === 0 || count($challenges) > 50) {
            json_error('Payload must contain between 1 and 50 challenges.');
        }

        $imported = [];
        $pdo->beginTransaction();
        try {
            $chalStmt = $pdo->prepare('
                INSERT INTO challenges (room_id, title, description, language, difficulty, starter_code, deadline, rubrics_json)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ');
            $tcStmt = $pdo->prepare('
                INSERT INTO test_cases (challenge_id, input, expected_output, is_hidden)
                VALUES (?, ?, ?, ?)
            ');

            foreach ($challenges as $index => $c) {
                $label = 'Challenge ' . ((int)$index + 1);
                if (!is_array($c)) {
                    throw new InvalidArgumentException("{$label} must be an object.");
                }
                foreach (['title', 'description', 'language', 'difficulty'] as $requiredField) {
                    if (isset($c[$requiredField]) && !is_string($c[$requiredField])) {
                        throw new InvalidArgumentException("{$label}: {$requiredField} must be text.");
                    }
                }
                $title = trim($c['title'] ?? '');
                $desc  = trim($c['description'] ?? '');
                $lang  = trim($c['language'] ?? 'Python');
                $diff  = trim($c['difficulty'] ?? 'Medium');
                if ($title === '' || mb_strlen($title) > 160) {
                    throw new InvalidArgumentException("{$label}: title must be 1–160 characters.");
                }
                if ($desc === '') {
                    throw new InvalidArgumentException("{$label}: add a problem description.");
                }
                if (!in_array($lang, ['C++', 'Python', 'Java'], true)) {
                    throw new InvalidArgumentException("{$label}: language must be C++, Python, or Java.");
                }
                if (!in_array($diff, ['Easy', 'Medium', 'Hard'], true)) {
                    throw new InvalidArgumentException("{$label}: difficulty must be Easy, Medium, or Hard.");
                }
                if (isset($c['starter_code']) && !is_string($c['starter_code'])) {
                    throw new InvalidArgumentException("{$label}: starter_code must be a string.");
                }
                $starter = isset($c['starter_code']) ? $c['starter_code'] : null;
                if (isset($c['deadline']) && !is_string($c['deadline'])) {
                    throw new InvalidArgumentException("{$label}: deadline must be text.");
                }
                $deadlineRaw = trim($c['deadline'] ?? '');
                $ts = $deadlineRaw !== '' ? strtotime($deadlineRaw) : (time() + 7 * 86400);
                $deadline = date('Y-m-d H:i:s', $ts !== false ? $ts : time() + 7 * 86400);

                $testCases = $c['test_cases'] ?? null;
                if (!is_array($testCases) || count($testCases) === 0 || count($testCases) > 100) {
                    throw new InvalidArgumentException("{$label}: provide between 1 and 100 test cases.");
                }
                foreach ($testCases as $testIndex => $test) {
                    if (!is_array($test) || !is_string($test['input'] ?? null) || !is_string($test['expected_output'] ?? null)) {
                        throw new InvalidArgumentException("{$label}, test case " . ((int)$testIndex + 1) . ": input and expected_output must be strings.");
                    }
                    if (isset($test['is_hidden']) && !in_array($test['is_hidden'], [true, false, 0, 1], true)) {
                        throw new InvalidArgumentException("{$label}, test case " . ((int)$testIndex + 1) . ": is_hidden must be true or false.");
                    }
                }

                [$rubrics, $rubricError] = rubric_from_input($c['rubrics'] ?? null);
                if ($rubricError !== null) {
                    throw new InvalidArgumentException("\"{$title}\": {$rubricError}");
                }
                $rubricsJson = json_encode($rubrics, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);

                $chalStmt->execute([$roomId, $title, $desc, $lang, $diff, $starter, $deadline, $rubricsJson]);
                $cId = (int)$pdo->lastInsertId();

                foreach ($testCases as $tc) {
                    $input = $tc['input'];
                    $expected = $tc['expected_output'];
                    $isHidden = !empty($tc['is_hidden']) ? 1 : 0;
                    $tcStmt->execute([$cId, $input, $expected, $isHidden]);
                }

                $imported[] = [
                    'challenge_id' => $cId,
                    'room_id'      => $roomId,
                    'title'        => $title,
                    'language'     => $lang,
                    'difficulty'   => $diff,
                    'deadline'     => $deadline,
                    'test_cases'   => count($testCases),
                ];
            }

            $pdo->commit();
            json_response([
                'imported'   => count($imported),
                'challenges' => $imported,
            ], 201);
            return true;
        } catch (Throwable $e) {
            $pdo->rollBack();
            error_log((string)$e);
            json_error('Nothing was imported. ' . ($e instanceof InvalidArgumentException ? $e->getMessage() : 'Check the file and try again.'), $e instanceof InvalidArgumentException ? 400 : 500);
        }
    }


    // POST /api/rooms/:id/posts { body } (announcement)
    if ($method === 'POST' && preg_match('#^/api/rooms/(\d+)/posts$#', $path, $m)) {
        $user = require_role('professor');
        $room = managed_room($pdo, $user, (int)$m[1]);
        $text = trim((string)(read_json()['body'] ?? ''));
        if ($text === '' || mb_strlen($text) > 5000) {
            json_error('Write an announcement of up to 5,000 characters.');
        }
        $pdo->prepare('INSERT INTO room_posts (room_id, author_id, body) VALUES (?, ?, ?)')->execute([$room['room_id'], $user['user_id'], $text]);
        json_response(['posts' => room_posts($pdo, (int)$room['room_id'])], 201);
    }

    // DELETE /api/rooms/:id/posts/:postId
    if ($method === 'DELETE' && preg_match('#^/api/rooms/(\d+)/posts/(\d+)$#', $path, $m)) {
        $user = require_role('professor');
        $room = managed_room($pdo, $user, (int)$m[1]);
        $pdo->prepare('DELETE FROM room_posts WHERE post_id = ? AND room_id = ?')->execute([(int)$m[2], $room['room_id']]);
        json_response(['posts' => room_posts($pdo, (int)$room['room_id'])]);
    }

    // GET /api/rooms/:id/challenges/export (full challenges, in the format the importer reads)
    if ($method === 'GET' && preg_match('#^/api/rooms/(\d+)/challenges/export$#', $path, $m)) {
        $user = require_role('professor');
        $room = managed_room($pdo, $user, (int)$m[1]);
        $stmt = $pdo->prepare('SELECT * FROM challenges WHERE room_id = ? ORDER BY challenge_id');
        $stmt->execute([$room['room_id']]);
        $tc = $pdo->prepare('SELECT input, expected_output, is_hidden FROM test_cases WHERE challenge_id = ? ORDER BY test_case_id');
        $out = [];
        foreach ($stmt->fetchAll() as $c) {
            $tc->execute([$c['challenge_id']]);
            $out[] = [
                'title' => $c['title'], 'description' => $c['description'], 'language' => $c['language'],
                'difficulty' => $c['difficulty'], 'starter_code' => $c['starter_code'], 'deadline' => $c['deadline'],
                'rubrics' => rubric_decode($c['rubrics_json']), 'test_cases' => $tc->fetchAll(),
            ];
        }
        json_response(['challenges' => $out]);
    }


    // GET /api/rooms/:id/live-monitor[?challenge_id=N]
    if ($method === 'GET' && preg_match('#^/api/rooms/(\d+)/live-monitor$#', $path, $m)) {
        $user = require_professor();
        $roomId = (int)$m[1];
        $room = format_room(managed_room($pdo, $user, $roomId), true);

        // Fetch challenges for this room
        $chalStmt = $pdo->prepare('
            SELECT challenge_id, title, deadline, starts_at
            FROM challenges
            WHERE room_id = ?
            ORDER BY challenge_id DESC
        ');
        $chalStmt->execute([$roomId]);
        $challenges = $chalStmt->fetchAll();

        // Determine active challenge (from query param or most recent)
        $challengeId = isset($_GET['challenge_id']) ? (int)$_GET['challenge_id'] : 0;
        $activeChallenge = null;
        if ($challengeId > 0) {
            foreach ($challenges as $c) {
                if ((int)$c['challenge_id'] === $challengeId) { $activeChallenge = $c; break; }
            }
        }
        if (!$activeChallenge && count($challenges) > 0) {
            $activeChallenge = $challenges[0];
            $challengeId = (int)$activeChallenge['challenge_id'];
        }

        // Get total test count for the active challenge
        $tcCountStmt = $pdo->prepare('SELECT COUNT(*) FROM test_cases WHERE challenge_id = ?');
        $tcCountStmt->execute([$challengeId ?: 0]);
        $totalTestCount = (int)$tcCountStmt->fetchColumn();

        // Get enrolled students
        $studStmt = $pdo->prepare('
            SELECT u.user_id, u.first_name, u.middle_name, u.last_name, u.student_number
            FROM enrollments e
            JOIN users u ON e.student_id = u.user_id
            WHERE e.room_id = ? AND e.status = "active"
            ORDER BY u.last_name ASC, u.first_name ASC
        ');
        $studStmt->execute([$roomId]);
        $students = $studStmt->fetchAll();

        // Fetch submissions + activity for active challenge in one pass
        $subMap = [];
        if ($challengeId > 0) {
            $subStmt = $pdo->prepare('
                SELECT
                    s.submission_id,
                    s.student_id,
                    s.status,
                    s.final_score,
                    s.submitted_at,
                    COALESCE(SUM(CASE WHEN tr.passed = 1 THEN 1 ELSE 0 END), 0) AS passed_count,
                    COUNT(tr.result_id) AS tested_count,
                    COALESCE(MAX(CASE WHEN al_ts.event_type = "tab_switch"   THEN al_ts.event_count ELSE 0 END), 0) AS tab_switches,
                    COALESCE(MAX(CASE WHEN al_wb.event_type = "window_blur"  THEN al_wb.event_count ELSE 0 END), 0) AS window_blurs,
                    (SELECT COALESCE(SUM(al.event_count), 0) FROM activity_logs al WHERE al.submission_id = s.submission_id
                     AND al.event_type IN ("copy_attempt", "cut_attempt", "paste_attempt")) AS copy_attempts
                FROM submissions s
                LEFT JOIN test_results tr   ON tr.submission_id = s.submission_id
                LEFT JOIN activity_logs al_ts ON al_ts.submission_id = s.submission_id AND al_ts.event_type = "tab_switch"
                LEFT JOIN activity_logs al_wb ON al_wb.submission_id = s.submission_id AND al_wb.event_type = "window_blur"
                WHERE s.challenge_id = ?
                GROUP BY s.submission_id
            ');
            $subStmt->execute([$challengeId]);
            foreach ($subStmt->fetchAll() as $row) {
                $subMap[(int)$row['student_id']] = $row;
            }
        }

        // Build student proctor rows
        $totalStudents = count($students);
        $inProgress = 0;
        $submitted   = 0;
        $perfectScores = 0;
        $flagged = 0;

        $studentRows = [];
        foreach ($students as $st) {
            $uid  = (int)$st['user_id'];
            $sub  = $subMap[$uid] ?? null;

            $status      = 'not_started';
            $passedCount = 0;
            $score       = null;
            $tabSwitches = 0;
            $windowBlurs = 0;
            $copyAttempts = 0;
            $isFlagged   = false;

            if ($sub) {
                $rawStatus = $sub['status'];
                if ($rawStatus === 'in_progress') {
                    $status = 'in_progress';
                    $inProgress++;
                } else {
                    $status = 'submitted';
                    $submitted++;
                }
                $passedCount  = (int)$sub['passed_count'];
                $score        = $sub['final_score'] !== null ? (int)$sub['final_score'] : null;
                $tabSwitches  = (int)$sub['tab_switches'];
                $windowBlurs  = (int)$sub['window_blurs'];
                $copyAttempts = (int)$sub['copy_attempts'];
                $isFlagged    = ($tabSwitches >= 3 || $windowBlurs >= 5 || $copyAttempts >= 3);

                if ($rawStatus === 'graded' && $totalTestCount > 0 && $passedCount >= $totalTestCount) {
                    $perfectScores++;
                }
                if ($isFlagged) {
                    $flagged++;
                }
            }

            $studentRows[] = [
                'user_id'        => $uid,
                'full_name'      => trim($st['first_name'] . ' ' . ($st['middle_name'] ? $st['middle_name'] . ' ' : '') . $st['last_name']),
                'student_number' => $st['student_number'],
                'status'         => $status,
                'passed_count'   => $passedCount,
                'total_count'    => $totalTestCount,
                'score'          => $score,
                'tab_switches'   => $tabSwitches,
                'window_blurs'   => $windowBlurs,
                'copy_attempts'  => $copyAttempts,
                'is_flagged'     => $isFlagged,
                'submission_id'  => $sub ? (int)$sub['submission_id'] : null,
            ];
        }

        json_response([
            'room'             => $room,
            'challenges'       => $challenges,
            'active_challenge' => $activeChallenge,
            'students'         => $studentRows,
            'summary'          => [
                'total'         => $totalStudents,
                'not_started'   => $totalStudents - $inProgress - $submitted,
                'in_progress'   => $inProgress,
                'submitted'     => $submitted,
                'perfect_scores' => $perfectScores,
                'flagged'       => $flagged,
            ],
        ]);
        return true;
    }

    // POST /api/rooms/:id/batch-approve
    if ($method === 'POST' && preg_match('#^/api/rooms/(\d+)/batch-approve$#', $path, $m)) {
        $user = require_professor();
        $roomId = (int)$m[1];
        $body   = read_json();

        $challengeId = (int)($body['challenge_id'] ?? 0);
        managed_room($pdo, $user, $roomId);
        $chal = $pdo->prepare('SELECT rubrics_json FROM challenges WHERE challenge_id = ? AND room_id = ?');
        $chal->execute([$challengeId, $roomId]);
        $row = $chal->fetch();
        if (!$row) {
            json_error('Challenge not found', 404);
        }
        // Full marks on every criterion for work that passed all tests and has no review yet.
        $rubric = rubric_decode($row['rubrics_json']);
        $scores = array_column($rubric, 'max_points', 'id');
        [$autoPoints, $manualPoints] = rubric_split($rubric, $scores);
        $subStmt = $pdo->prepare('
            SELECT s.submission_id
            FROM submissions s JOIN test_results tr ON tr.submission_id = s.submission_id
            WHERE s.challenge_id = ? AND s.status = "graded"
            GROUP BY s.submission_id
            HAVING MIN(tr.passed) = 1
        ');
        $subStmt->execute([$challengeId]);
        $ids = $subStmt->fetchAll(PDO::FETCH_COLUMN);

        $pdo->beginTransaction();
        try {
            $upd = $pdo->prepare('UPDATE submissions SET status = "reviewed", auto_score = ?, manual_score = ?, final_score = ?, rubric_scores_json = ? WHERE submission_id = ?');
            $rev = $pdo->prepare('INSERT INTO reviews (submission_id, reviewed_by, feedback) VALUES (?, ?, "") ON DUPLICATE KEY UPDATE reviewed_by = VALUES(reviewed_by)');
            foreach ($ids as $id) {
                $upd->execute([$autoPoints, $manualPoints, min(100, $autoPoints + $manualPoints), json_encode($scores, JSON_FORCE_OBJECT), $id]);
                $rev->execute([$id, $user['user_id']]);
            }
            $pdo->commit();
        } catch (Throwable $e) {
            $pdo->rollBack();
            throw $e;
        }
        json_response(['approved_count' => count($ids), 'challenge_id' => $challengeId]);
    }

    return false;
}
