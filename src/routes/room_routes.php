<?php
declare(strict_types=1);

require_once __DIR__ . '/../db.php';
require_once __DIR__ . '/../response.php';
require_once __DIR__ . '/../auth.php';
require_once __DIR__ . '/../term.php';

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

function handle_room_routes(string $method, string $path): bool
{
    $pdo = db();

    // GET /api/academic-term
    if ($method === 'GET' && $path === '/api/academic-term') {
        json_response(get_academic_term_config($pdo));
        return true;
    }

    // POST /api/academic-term (Admin or Professor can configure term in advance)
    if ($method === 'POST' && $path === '/api/academic-term') {
        $user = require_auth();
        if ($user['role'] !== 'professor' && empty($user['is_admin'])) {
            json_error('Forbidden. Only professors and administrators can configure academic terms.', 403);
        }
        $body = read_json();
        $mode = in_array($body['term_mode'] ?? '', ['auto', 'manual'], true) ? $body['term_mode'] : 'manual';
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

    // GET /api/rooms (supports ?school_year=&semester=&year_level=&section=)
    if ($method === 'GET' && $path === '/api/rooms') {
        $user = require_auth();

        $sy = trim($_GET['school_year'] ?? '');
        $sem = trim($_GET['semester'] ?? '');
        $yl = trim($_GET['year_level'] ?? '');
        $sec = trim($_GET['section'] ?? '');

        if ($user['role'] === 'student') {
            $sql = '
                SELECT 
                    r.room_id,
                    r.name,
                    r.school_year,
                    r.semester,
                    r.year_level,
                    r.section,
                    CONCAT(u.first_name, " ", u.last_name) AS professor_name,
                    (SELECT COUNT(*) FROM challenges c WHERE c.room_id = r.room_id) AS challenge_count
                FROM enrollments e
                JOIN rooms r ON e.room_id = r.room_id
                JOIN users u ON r.created_by = u.user_id
                WHERE e.student_id = ?
            ';
            $params = [$user['user_id']];

            if ($sy !== '')  { $sql .= ' AND r.school_year = ?'; $params[] = $sy; }
            if ($sem !== '') { $sql .= ' AND r.semester = ?';    $params[] = $sem; }
            if ($yl !== '')  { $sql .= ' AND r.year_level = ?';  $params[] = $yl; }
            if ($sec !== '') { $sql .= ' AND r.section = ?';     $params[] = $sec; }

            $sql .= ' ORDER BY r.room_id DESC';
            $stmt = $pdo->prepare($sql);
            $stmt->execute($params);
            json_response(['rooms' => $stmt->fetchAll()]);
            return true;
        }

        // Professor view
        $sql = '
            SELECT 
                r.room_id,
                r.name,
                r.join_code,
                r.school_year,
                r.semester,
                r.year_level,
                r.section,
                (SELECT COUNT(*) FROM enrollments e WHERE e.room_id = r.room_id) AS student_count,
                (SELECT COUNT(*) FROM challenges c WHERE c.room_id = r.room_id) AS challenge_count
            FROM rooms r
            WHERE (r.created_by = ? OR ? = 1)
        ';
        $params = [$user['user_id'], empty($user['is_admin']) ? 0 : 1];

        if ($sy !== '')  { $sql .= ' AND r.school_year = ?'; $params[] = $sy; }
        if ($sem !== '') { $sql .= ' AND r.semester = ?';    $params[] = $sem; }
        if ($yl !== '')  { $sql .= ' AND r.year_level = ?';  $params[] = $yl; }
        if ($sec !== '') { $sql .= ' AND r.section = ?';     $params[] = $sec; }

        $sql .= ' ORDER BY r.room_id DESC';
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        json_response(['rooms' => $stmt->fetchAll()]);
        return true;
    }

    // POST /api/rooms (create room - professor only)
    if ($method === 'POST' && $path === '/api/rooms') {
        $user = require_role('professor');
        $body = read_json();
        $name = trim($body['name'] ?? '');

        if ($name === '') {
            json_error('Room name is required');
        }

        $termConfig = get_academic_term_config($pdo);
        $schoolYear = trim($body['school_year'] ?? '') ?: $termConfig['active_school_year'];
        $semester   = trim($body['semester'] ?? '') ?: $termConfig['active_semester'];
        $yearLevel  = trim($body['year_level'] ?? '') ?: '2nd Year';
        $section    = trim($body['section'] ?? '') ?: 'BSCS 2B';

        $joinCode = generate_join_code($pdo);
        $stmt = $pdo->prepare('
            INSERT INTO rooms (created_by, name, join_code, school_year, semester, year_level, section)
            VALUES (?, ?, ?, ?, ?, ?, ?)
        ');
        $stmt->execute([$user['user_id'], $name, $joinCode, $schoolYear, $semester, $yearLevel, $section]);
        $roomId = (int)$pdo->lastInsertId();

        json_response([
            'room' => [
                'room_id'     => $roomId,
                'name'        => $name,
                'join_code'   => $joinCode,
                'school_year' => $schoolYear,
                'semester'    => $semester,
                'year_level'  => $yearLevel,
                'section'     => $section,
            ]
        ], 201);
        return true;
    }

    // POST /api/rooms/join (student joins via join code)
    if ($method === 'POST' && $path === '/api/rooms/join') {
        $user = require_role('student');
        $body = read_json();
        $code = strtoupper(trim($body['join_code'] ?? ''));

        if ($code === '') {
            json_error('Please enter a join code');
        }

        $stmt = $pdo->prepare('SELECT room_id, name, school_year, semester, year_level, section FROM rooms WHERE join_code = ? LIMIT 1');
        $stmt->execute([$code]);
        $room = $stmt->fetch();

        if (!$room) {
            json_error('Invalid join code. Room not found.', 404);
        }

        $roomId = (int)$room['room_id'];

        // Enroll (ignore duplicate)
        $enrollStmt = $pdo->prepare('INSERT IGNORE INTO enrollments (room_id, student_id) VALUES (?, ?)');
        $enrollStmt->execute([$roomId, $user['user_id']]);

        json_response([
            'room' => [
                'room_id'     => $roomId,
                'name'        => $room['name'],
                'school_year' => $room['school_year'],
                'semester'    => $room['semester'],
                'year_level'  => $room['year_level'],
                'section'     => $room['section'],
            ]
        ]);
        return true;
    }

    // GET /api/rooms/:id
    if ($method === 'GET' && preg_match('#^/api/rooms/(\d+)$#', $path, $m)) {
        $user = require_auth();
        $roomId = (int)$m[1];

        $roomStmt = $pdo->prepare('
            SELECT r.room_id, r.name, r.created_by, r.join_code,
                   r.school_year, r.semester, r.year_level, r.section,
                   CONCAT(u.first_name, " ", u.last_name) AS professor_name
            FROM rooms r
            JOIN users u ON r.created_by = u.user_id
            WHERE r.room_id = ?
            LIMIT 1
        ');
        $roomStmt->execute([$roomId]);
        $room = $roomStmt->fetch();

        if (!$room) {
            json_error('Room not found', 404);
        }

        if ($user['role'] === 'student') {
            // Check enrollment
            $enr = $pdo->prepare('SELECT enrollment_id FROM enrollments WHERE room_id = ? AND student_id = ? LIMIT 1');
            $enr->execute([$roomId, $user['user_id']]);
            if (!$enr->fetch()) {
                json_error('You are not enrolled in this room', 403);
            }

            $chalStmt = $pdo->prepare('
                SELECT 
                    c.challenge_id,
                    c.title,
                    c.language,
                    c.deadline,
                    s.submission_id,
                    s.status,
                    s.final_score
                FROM challenges c
                LEFT JOIN submissions s ON c.challenge_id = s.challenge_id AND s.student_id = ?
                WHERE c.room_id = ?
                ORDER BY c.deadline ASC
            ');
            $chalStmt->execute([$user['user_id'], $roomId]);
            $challenges = $chalStmt->fetchAll();

            $studStmt = $pdo->prepare('
                SELECT u.user_id, u.first_name, u.middle_name, u.last_name, u.email, u.student_number, u.year_level, u.section
                FROM enrollments e
                JOIN users u ON e.student_id = u.user_id
                WHERE e.room_id = ?
                ORDER BY u.last_name ASC
            ');
            $studStmt->execute([$roomId]);
            $students = $studStmt->fetchAll();

            unset($room['join_code']);

            json_response([
                'room'       => $room,
                'challenges' => $challenges,
                'students'   => $students,
            ]);
            return true;
        }

        // Professor view
        if ((int)$room['created_by'] !== (int)$user['user_id'] && empty($user['is_admin'])) {
            json_error('Forbidden. You do not manage this room.', 403);
        }

        $chalStmt = $pdo->prepare('
            SELECT 
                c.challenge_id,
                c.title,
                c.language,
                c.deadline,
                (SELECT COUNT(*) FROM test_cases tc WHERE tc.challenge_id = c.challenge_id) AS test_case_count,
                (SELECT COUNT(*) FROM submissions s WHERE s.challenge_id = c.challenge_id AND s.status != "in_progress") AS submission_count
            FROM challenges c
            WHERE c.room_id = ?
            ORDER BY c.deadline DESC
        ');
        $chalStmt->execute([$roomId]);
        $challenges = $chalStmt->fetchAll();

        $studStmt = $pdo->prepare('
            SELECT u.user_id, u.first_name, u.middle_name, u.last_name, u.email, u.student_number, u.year_level, u.section
            FROM enrollments e
            JOIN users u ON e.student_id = u.user_id
            WHERE e.room_id = ?
            ORDER BY u.last_name ASC
        ');
        $studStmt->execute([$roomId]);
        $students = $studStmt->fetchAll();

        json_response([
            'room'       => $room,
            'challenges' => $challenges,
            'students'   => $students,
        ]);
        return true;
    }

    return false;
}
