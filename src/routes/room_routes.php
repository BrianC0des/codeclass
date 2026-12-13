<?php
declare(strict_types=1);

require_once __DIR__ . '/../db.php';
require_once __DIR__ . '/../response.php';
require_once __DIR__ . '/../auth.php';
require_once __DIR__ . '/../term.php';
require_once __DIR__ . '/../grader.php';
require_once __DIR__ . '/../challenge_access.php';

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

function room_posts(PDO $pdo, int $roomId, array $viewer): array
{
    $stmt = $pdo->prepare('
        SELECT p.post_id, p.author_id, p.body, p.created_at, CONCAT(u.first_name, " ", u.last_name) AS author
        FROM room_posts p JOIN users u ON u.user_id = p.author_id
        WHERE p.room_id = ? ORDER BY p.post_id DESC LIMIT 100
    ');
    $stmt->execute([$roomId]);
    $posts = $stmt->fetchAll();
    if (!$posts) {
        return [];
    }

    $comments = $pdo->prepare('
        SELECT c.comment_id, c.post_id, c.author_id, c.body, c.created_at,
               CONCAT(u.first_name, " ", u.last_name) AS author
        FROM room_post_comments c
        JOIN room_posts p ON p.post_id = c.post_id
        JOIN users u ON u.user_id = c.author_id
        WHERE p.room_id = ?
        ORDER BY c.comment_id ASC
    ');
    $comments->execute([$roomId]);
    $byPost = [];
    $canModerate = ($viewer['role'] ?? '') === 'professor';
    foreach ($comments->fetchAll() as $comment) {
        $comment['can_delete'] = $canModerate || (int)$comment['author_id'] === (int)$viewer['user_id'];
        $byPost[(int)$comment['post_id']][] = $comment;
    }
    foreach ($posts as &$post) {
        $post['comments'] = $byPost[(int)$post['post_id']] ?? [];
    }
    unset($post);
    return $posts;
}

function managed_room(PDO $pdo, array $user, int $roomId): array
{
    $stmt = $pdo->prepare('SELECT room_id, name, created_by, institution_id FROM rooms WHERE room_id = ?');
    $stmt->execute([$roomId]);
    $room = $stmt->fetch();
    if (!$room) {
        json_error('Room not found', 404);
    }
    if (!is_room_manager($user, $room)) {
        json_error('Forbidden. You do not manage this room.', 403);
    }
    return $room;
}

function member_room(PDO $pdo, array $user, int $roomId): array
{
    $stmt = $pdo->prepare('SELECT room_id, created_by, institution_id FROM rooms WHERE room_id = ?');
    $stmt->execute([$roomId]);
    $room = $stmt->fetch();
    if (!$room) {
        json_error('Room not found', 404);
    }
    if ((int)$room['institution_id'] !== (int)($user['institution_id'] ?? 0)) {
        json_error('Forbidden. This room belongs to another institution.', 403);
    }
    if (($user['role'] ?? '') === 'student') {
        $enrollment = $pdo->prepare('SELECT 1 FROM enrollments WHERE room_id = ? AND student_id = ?');
        $enrollment->execute([$roomId, $user['user_id']]);
        if (!$enrollment->fetchColumn()) {
            json_error('You are not enrolled in this room', 403);
        }
    } elseif (!is_room_manager($user, $room)) {
        json_error('Forbidden. You do not manage this room.', 403);
    }
    return $room;
}

function handle_room_routes(string $method, string $path): bool
{
    $pdo = db();

    // GET /api/academic-term
    if ($method === 'GET' && $path === '/api/academic-term') {
        $viewer = current_user();
        json_response(get_academic_term_config($pdo, $viewer ? (int)$viewer['institution_id'] : null));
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
        $semester   = trim($body['semester'] ?? '');

        save_academic_term($pdo, (int)$user['institution_id'], $mode, $schoolYear, $semester);

        json_response(get_academic_term_config($pdo, (int)$user['institution_id']));
        return true;
    }

    // GET /api/rooms (supports ?school_year=&semester=&year_level=&section=&program=&subject_code=)
    if ($method === 'GET' && $path === '/api/rooms') {
        $user = require_auth();

        $sy   = trim($_GET['school_year'] ?? '');
        $sem  = trim($_GET['semester'] ?? '');
        $yl   = trim($_GET['year_level'] ?? '');
        $sec  = trim($_GET['section'] ?? '');
        $prog = trim($_GET['program'] ?? '');
        $subj = trim($_GET['subject_code'] ?? '');

        if ($user['role'] === 'student') {
            $sql = '
                SELECT 
                    r.room_id,
                    r.name,
                    r.subject_code,
                    r.program,
                    r.school_year,
                    r.semester,
                    r.year_level,
                    r.section,
                    r.institution_id,
                    r.is_archived,
                    CONCAT(u.first_name, " ", u.last_name) AS professor_name,
                    (SELECT COUNT(*) FROM challenges c WHERE c.room_id = r.room_id) AS challenge_count
                FROM enrollments e
                JOIN rooms r ON e.room_id = r.room_id
                JOIN users u ON r.created_by = u.user_id
                WHERE e.student_id = ? AND r.institution_id = ?
            ';
            $params = [$user['user_id'], (int)($user['institution_id'] ?? 0)];

            if ($sy !== '')   { $sql .= ' AND r.school_year = ?';   $params[] = $sy; }
            if ($sem !== '')  { $sql .= ' AND r.semester = ?';      $params[] = $sem; }
            if ($yl !== '')   { $sql .= ' AND r.year_level = ?';    $params[] = $yl; }
            if ($sec !== '')  { $sql .= ' AND r.section = ?';       $params[] = $sec; }
            if ($prog !== '') { $sql .= ' AND (r.program = ? OR r.program = "ALL")'; $params[] = $prog; }
            if ($subj !== '') { $sql .= ' AND r.subject_code = ?';  $params[] = $subj; }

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
                r.subject_code,
                r.program,
                r.school_year,
                r.semester,
                r.year_level,
                r.section,
                r.institution_id,
                r.is_archived,
                (SELECT COUNT(*) FROM enrollments e WHERE e.room_id = r.room_id) AS student_count,
                (SELECT COUNT(*) FROM challenges c WHERE c.room_id = r.room_id) AS challenge_count
            FROM rooms r
            WHERE r.institution_id = ? AND (r.created_by = ? OR ? = 1)
        ';
        $params = [(int)($user['institution_id'] ?? 0), $user['user_id'], empty($user['is_admin']) ? 0 : 1];

        if ($sy !== '')   { $sql .= ' AND r.school_year = ?';   $params[] = $sy; }
        if ($sem !== '')  { $sql .= ' AND r.semester = ?';      $params[] = $sem; }
        if ($yl !== '')   { $sql .= ' AND r.year_level = ?';    $params[] = $yl; }
        if ($sec !== '')  { $sql .= ' AND r.section = ?';       $params[] = $sec; }
        if ($prog !== '') { $sql .= ' AND r.program = ?';       $params[] = $prog; }
        if ($subj !== '') { $sql .= ' AND r.subject_code = ?';  $params[] = $subj; }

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

        $termConfig  = get_academic_term_config($pdo, (int)$user['institution_id']);
        $schoolYear  = trim($body['school_year'] ?? '') ?: $termConfig['active_school_year'];
        $semester    = trim($body['semester'] ?? '') ?: $termConfig['active_semester'];
        $yearLevel   = trim($body['year_level'] ?? '') ?: 'All Years';
        $section     = trim($body['section'] ?? '') ?: 'All Sections';
        $program     = trim($body['program'] ?? '') ?: 'ALL';
        $subjectCode = trim($body['subject_code'] ?? '') ?: 'CS 101';
        $instId      = (int)($user['institution_id'] ?? 0);
        if ($instId <= 0) {
            json_error('Your account is not assigned to an institution.', 403);
        }

        $joinCode = generate_join_code($pdo);
        $stmt = $pdo->prepare('
            INSERT INTO rooms (institution_id, created_by, name, join_code, program, subject_code, school_year, semester, year_level, section)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ');
        $stmt->execute([$instId, $user['user_id'], $name, $joinCode, $program, $subjectCode, $schoolYear, $semester, $yearLevel, $section]);
        $roomId = (int)$pdo->lastInsertId();

        json_response([
            'room' => [
                'room_id'        => $roomId,
                'name'           => $name,
                'join_code'      => $joinCode,
                'subject_code'   => $subjectCode,
                'program'        => $program,
                'school_year'    => $schoolYear,
                'semester'       => $semester,
                'year_level'     => $yearLevel,
                'section'        => $section,
                'institution_id' => $instId,
            ]
        ], 201);
        return true;
    }

    // PUT /api/rooms/:id (update room metadata)
    if ($method === 'PUT' && preg_match('#^/api/rooms/(\d+)$#', $path, $m)) {
        $user = require_role('professor');
        $roomId = (int)$m[1];
        $body = read_json();

        $stmt = $pdo->prepare('SELECT * FROM rooms WHERE room_id = ? LIMIT 1');
        $stmt->execute([$roomId]);
        $room = $stmt->fetch();
        if (!$room) {
            json_error('Room not found', 404);
        }

        if (!is_room_manager($user, $room)) {
            json_error('Forbidden. You do not manage this room.', 403);
        }

        $name        = trim($body['name'] ?? $room['name']);
        $subjectCode = trim($body['subject_code'] ?? $room['subject_code'] ?? 'CS 101');
        $program     = trim($body['program'] ?? $room['program'] ?? 'ALL');
        $schoolYear  = trim($body['school_year'] ?? $room['school_year']);
        $semester    = trim($body['semester'] ?? $room['semester']);
        $yearLevel   = trim($body['year_level'] ?? $room['year_level']);
        $section     = trim($body['section'] ?? $room['section']);
        // Institution ownership is immutable through room metadata updates.
        $instId      = (int)($room['institution_id'] ?? $user['institution_id'] ?? 0);

        $upd = $pdo->prepare('
            UPDATE rooms
            SET name = ?, subject_code = ?, program = ?, school_year = ?, semester = ?, year_level = ?, section = ?, institution_id = ?
            WHERE room_id = ?
        ');
        $upd->execute([$name, $subjectCode, $program, $schoolYear, $semester, $yearLevel, $section, $instId, $roomId]);

        json_response([
            'room' => [
                'room_id'        => $roomId,
                'name'           => $name,
                'join_code'      => $room['join_code'],
                'subject_code'   => $subjectCode,
                'program'        => $program,
                'school_year'    => $schoolYear,
                'semester'       => $semester,
                'year_level'     => $yearLevel,
                'section'        => $section,
                'institution_id' => $instId,
            ]
        ]);
        return true;
    }

    // POST /api/rooms/:id/challenges/import (PHASE 2: Bulk Challenge Import)
    if ($method === 'POST' && preg_match('#^/api/rooms/(\d+)/challenges/import$#', $path, $m)) {
        $user = require_role('professor');
        $roomId = (int)$m[1];
        $body = read_json();

        $roomStmt = $pdo->prepare('SELECT room_id, created_by, institution_id FROM rooms WHERE room_id = ? LIMIT 1');
        $roomStmt->execute([$roomId]);
        $room = $roomStmt->fetch();
        if (!$room) {
            json_error('Room not found', 404);
        }

        if (!is_room_manager($user, $room)) {
            json_error('Forbidden. You do not manage this room.', 403);
        }

        $challenges = $body['challenges'] ?? null;
        if (!is_array($challenges) || count($challenges) === 0) {
            json_error('Payload must contain a non-empty "challenges" array');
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

            foreach ($challenges as $c) {
                $title = trim($c['title'] ?? '');
                $desc  = trim($c['description'] ?? '');
                $lang  = trim($c['language'] ?? 'Python');
                $diff  = trim($c['difficulty'] ?? 'Medium');
                $starter = isset($c['starter_code']) ? (string)$c['starter_code'] : null;
                $deadlineRaw = trim($c['deadline'] ?? '');
                $ts = $deadlineRaw !== '' ? strtotime($deadlineRaw) : (time() + 7 * 86400);
                $deadline = date('Y-m-d H:i:s', $ts !== false ? $ts : time() + 7 * 86400);

                if ($title === '' || $desc === '') {
                    continue;
                }

                [$rubrics, $rubricError] = rubric_from_input($c['rubrics'] ?? null);
                if ($rubricError !== null) {
                    throw new InvalidArgumentException("\"{$title}\": {$rubricError}");
                }
                $rubricsJson = json_encode($rubrics, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);

                $chalStmt->execute([$roomId, $title, $desc, $lang, $diff, $starter, $deadline, $rubricsJson]);
                $cId = (int)$pdo->lastInsertId();

                $testCases = $c['test_cases'] ?? [];
                if (is_array($testCases)) {
                    foreach ($testCases as $tc) {
                        $input = (string)($tc['input'] ?? '');
                        $expected = (string)($tc['expected_output'] ?? '');
                        $isHidden = !empty($tc['is_hidden']) ? 1 : 0;
                        $tcStmt->execute([$cId, $input, $expected, $isHidden]);
                    }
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

    // POST /api/rooms/join (student joins via join code)
    if ($method === 'POST' && $path === '/api/rooms/join') {
        $user = require_role('student');
        $body = read_json();
        // Codes get copied off a board: ignore spaces, dashes and letter case.
        $code = strtoupper((string)preg_replace('/[^A-Za-z0-9]/', '', (string)($body['join_code'] ?? '')));

        if ($code === '') {
            json_error('Please enter a join code');
        }

        $stmt = $pdo->prepare('SELECT room_id, name, subject_code, program, school_year, semester, year_level, section, institution_id, is_archived FROM rooms WHERE join_code = ? LIMIT 1');
        $stmt->execute([$code]);
        $room = $stmt->fetch();

        if (!$room) {
            json_error('No class uses that code. Check it with your professor.', 404);
        }

        if ((int)($room['institution_id'] ?? 0) !== (int)($user['institution_id'] ?? 0)) {
            json_error('This class belongs to a different school than your account.', 403);
        }
        if ((int)$room['is_archived'] === 1) {
            json_error('This class is archived and no longer accepts students.', 403);
        }

        $roomId = (int)$room['room_id'];

        // Enroll (ignore duplicate)
        $enrollStmt = $pdo->prepare('INSERT IGNORE INTO enrollments (room_id, student_id) VALUES (?, ?)');
        $enrollStmt->execute([$roomId, $user['user_id']]);

        json_response([
            'room' => [
                'room_id'      => $roomId,
                'name'         => $room['name'],
                'subject_code' => $room['subject_code'] ?? 'CS 101',
                'program'      => $room['program'] ?? 'ALL',
                'school_year'  => $room['school_year'],
                'semester'     => $room['semester'],
                'year_level'   => $room['year_level'],
                'section'      => $room['section'],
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
                   r.subject_code, r.program, r.institution_id,
                   r.school_year, r.semester, r.year_level, r.section,
                   r.is_archived,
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

        if ((int)($room['institution_id'] ?? 0) !== (int)($user['institution_id'] ?? 0)) {
            json_error('Forbidden. This room belongs to another institution.', 403);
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
                    c.difficulty,
                    c.deadline,
                    c.starts_at,
                    c.target_section,
                    s.submission_id,
                    s.status,
                    s.final_score,
                    rv.feedback AS feedback
                FROM challenges c
                LEFT JOIN submissions s ON c.challenge_id = s.challenge_id AND s.student_id = ?
                LEFT JOIN reviews rv ON rv.submission_id = s.submission_id
                WHERE c.room_id = ?
                ORDER BY c.deadline ASC
            ');
            $chalStmt->execute([$user['user_id'], $roomId]);
            $challenges = array_values(array_filter(
                $chalStmt->fetchAll(),
                static fn ($c) => section_matches($c['target_section'], $user['section'])
            ));

            $studStmt = $pdo->prepare('
                SELECT u.user_id, u.first_name, u.middle_name, u.last_name, u.program, u.year_level, u.section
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
                'posts'      => room_posts($pdo, $roomId, $user),
            ]);
            return true;
        }

        // Professor view
        if (!is_room_manager($user, $room)) {
            json_error('Forbidden. You do not manage this room.', 403);
        }

        $chalStmt = $pdo->prepare('
            SELECT 
                c.challenge_id,
                c.title,
                c.language,
                c.difficulty,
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
            SELECT u.user_id, u.first_name, u.middle_name, u.last_name, u.email, u.student_number, u.program, u.year_level, u.section,
                (SELECT COUNT(*) FROM submissions s JOIN challenges c ON c.challenge_id = s.challenge_id
                 WHERE c.room_id = e.room_id AND s.student_id = u.user_id AND s.status <> "in_progress") AS completed_count,
                (SELECT ROUND(AVG(s.final_score), 1) FROM submissions s JOIN challenges c ON c.challenge_id = s.challenge_id
                 WHERE c.room_id = e.room_id AND s.student_id = u.user_id AND s.status = "reviewed") AS avg_score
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
            'posts'      => room_posts($pdo, $roomId, $user),
        ]);
        return true;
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
        json_response(['posts' => room_posts($pdo, (int)$room['room_id'], $user)], 201);
    }

    // DELETE /api/rooms/:id/posts/:postId
    if ($method === 'DELETE' && preg_match('#^/api/rooms/(\d+)/posts/(\d+)$#', $path, $m)) {
        $user = require_role('professor');
        $room = managed_room($pdo, $user, (int)$m[1]);
        $pdo->prepare('DELETE FROM room_posts WHERE post_id = ? AND room_id = ?')->execute([(int)$m[2], $room['room_id']]);
        json_response(['posts' => room_posts($pdo, (int)$room['room_id'], $user)]);
    }

    // POST /api/rooms/:id/posts/:postId/comments
    if ($method === 'POST' && preg_match('#^/api/rooms/(\d+)/posts/(\d+)/comments$#', $path, $m)) {
        $user = require_auth();
        $room = member_room($pdo, $user, (int)$m[1]);
        $postId = (int)$m[2];
        $post = $pdo->prepare('SELECT 1 FROM room_posts WHERE post_id = ? AND room_id = ?');
        $post->execute([$postId, $room['room_id']]);
        if (!$post->fetchColumn()) {
            json_error('Announcement not found', 404);
        }
        $text = trim((string)(read_json()['body'] ?? ''));
        if ($text === '' || mb_strlen($text) > 1000) {
            json_error('Write a comment of up to 1,000 characters.');
        }
        $pdo->prepare('INSERT INTO room_post_comments (post_id, author_id, body) VALUES (?, ?, ?)')
            ->execute([$postId, $user['user_id'], $text]);
        json_response(['posts' => room_posts($pdo, (int)$room['room_id'], $user)], 201);
    }

    // DELETE /api/rooms/:id/posts/:postId/comments/:commentId
    if ($method === 'DELETE' && preg_match('#^/api/rooms/(\d+)/posts/(\d+)/comments/(\d+)$#', $path, $m)) {
        $user = require_auth();
        $room = member_room($pdo, $user, (int)$m[1]);
        $comment = $pdo->prepare('
            SELECT c.comment_id, c.author_id
            FROM room_post_comments c
            JOIN room_posts p ON p.post_id = c.post_id
            WHERE c.comment_id = ? AND c.post_id = ? AND p.room_id = ?
        ');
        $comment->execute([(int)$m[3], (int)$m[2], $room['room_id']]);
        $found = $comment->fetch();
        if (!$found) {
            json_error('Comment not found', 404);
        }
        if ((int)$found['author_id'] !== (int)$user['user_id'] && !is_room_manager($user, $room)) {
            json_error('You can only delete your own comments.', 403);
        }
        $pdo->prepare('DELETE FROM room_post_comments WHERE comment_id = ?')->execute([$found['comment_id']]);
        json_response(['posts' => room_posts($pdo, (int)$room['room_id'], $user)]);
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

    // PUT /api/rooms/:id/archive (accepts { is_archived: 0|1 })
    if ($method === 'PUT' && preg_match('#^/api/rooms/(\d+)/archive$#', $path, $m)) {
        $user = require_role('professor');
        $roomId = (int)$m[1];
        $body = read_json();

        $stmt = $pdo->prepare('SELECT room_id, created_by, institution_id FROM rooms WHERE room_id = ? LIMIT 1');
        $stmt->execute([$roomId]);
        $room = $stmt->fetch();
        if (!$room) {
            json_error('Room not found', 404);
        }
        if (!is_room_manager($user, $room)) {
            json_error('Forbidden. You do not manage this room.', 403);
        }

        $isArchived = !empty($body['is_archived']) ? 1 : 0;
        $pdo->prepare('UPDATE rooms SET is_archived = ? WHERE room_id = ?')
            ->execute([$isArchived, $roomId]);

        json_response(['room_id' => $roomId, 'is_archived' => $isArchived]);
        return true;
    }

    // DELETE /api/rooms/:id/leave (student unenrolls)
    if ($method === 'DELETE' && preg_match('#^/api/rooms/(\d+)/leave$#', $path, $m)) {
        $user = require_role('student');
        $roomId = (int)$m[1];

        $enr = $pdo->prepare('SELECT enrollment_id FROM enrollments WHERE room_id = ? AND student_id = ? LIMIT 1');
        $enr->execute([$roomId, $user['user_id']]);
        if (!$enr->fetch()) {
            json_error('You are not enrolled in this room', 404);
        }

        $pdo->prepare('DELETE FROM enrollments WHERE room_id = ? AND student_id = ?')
            ->execute([$roomId, $user['user_id']]);

        json_response(['success' => true]);
        return true;
    }

    // DELETE /api/rooms/:id (professor/admin deletes room and cascades)
    if ($method === 'DELETE' && preg_match('#^/api/rooms/(\d+)$#', $path, $m)) {
        $user = require_role('professor');
        $roomId = (int)$m[1];

        $stmt = $pdo->prepare('SELECT room_id, name, created_by, institution_id FROM rooms WHERE room_id = ? LIMIT 1');
        $stmt->execute([$roomId]);
        $room = $stmt->fetch();
        if (!$room) {
            json_error('Room not found', 404);
        }
        if (!is_room_manager($user, $room)) {
            json_error('Forbidden. You do not manage this room.', 403);
        }

        $body = read_json();
        $reason = trim((string)($body['reason'] ?? ''));

        // Save deletion reason in audit logs before cascading deletion
        try {
            $details = sprintf(
                'Deleted classroom "%s" (ID: %d). Reason: %s',
                $room['name'] ?? 'Untitled',
                $roomId,
                $reason !== '' ? $reason : 'No specific reason provided'
            );
            $logStmt = $pdo->prepare('INSERT INTO admin_audit_logs (admin_id, action, details) VALUES (?, ?, ?)');
            $logStmt->execute([(int)$user['user_id'], 'delete_room', $details]);
        } catch (Throwable) {
            // graceful fallback
        }

        // Foreign keys cascade: enrollments, challenges -> test_cases, submissions -> activity_logs/reviews
        $pdo->prepare('DELETE FROM rooms WHERE room_id = ?')->execute([$roomId]);

        json_response(['success' => true, 'reason_recorded' => $reason]);
        return true;
    }

    // GET /api/rooms/:id/live-monitor[?challenge_id=N]
    if ($method === 'GET' && preg_match('#^/api/rooms/(\d+)/live-monitor$#', $path, $m)) {
        $user = require_auth();
        if ($user['role'] !== 'professor' && empty($user['is_admin'])) {
            json_error('Forbidden. Only professors and administrators can access the live monitor.', 403);
        }
        $roomId = (int)$m[1];

        // Verify room ownership/admin
        $roomStmt = $pdo->prepare('SELECT room_id, name, join_code, subject_code, section, created_by, institution_id FROM rooms WHERE room_id = ? LIMIT 1');
        $roomStmt->execute([$roomId]);
        $room = $roomStmt->fetch();
        if (!$room) {
            json_error('Room not found', 404);
        }
        if (!is_room_manager($user, $room)) {
            json_error('Forbidden. You do not manage this room.', 403);
        }

        // Fetch challenges for this room
        $chalStmt = $pdo->prepare('
            SELECT challenge_id, title, deadline, starts_at, target_section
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
            SELECT u.user_id, u.first_name, u.middle_name, u.last_name, u.student_number, u.section
            FROM enrollments e
            JOIN users u ON e.student_id = u.user_id
            WHERE e.room_id = ?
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
                'section'        => $st['section'],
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
        $user = require_auth();
        if ($user['role'] !== 'professor' && empty($user['is_admin'])) {
            json_error('Forbidden. Only professors and administrators can batch-approve.', 403);
        }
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
        $scores = array_column(rubric_decode($row['rubrics_json']), 'max_points', 'id');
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
            $upd = $pdo->prepare('UPDATE submissions SET status = "reviewed", final_score = ?, rubric_scores_json = ? WHERE submission_id = ?');
            $rev = $pdo->prepare('INSERT INTO reviews (submission_id, reviewed_by, feedback) VALUES (?, ?, "") ON DUPLICATE KEY UPDATE reviewed_by = VALUES(reviewed_by)');
            foreach ($ids as $id) {
                $upd->execute([min(100, array_sum($scores)), json_encode($scores, JSON_FORCE_OBJECT), $id]);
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
