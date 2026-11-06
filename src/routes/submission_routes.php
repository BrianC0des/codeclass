<?php
declare(strict_types=1);

require_once __DIR__ . '/../db.php';
require_once __DIR__ . '/../response.php';
require_once __DIR__ . '/../auth.php';
require_once __DIR__ . '/../grader.php';

function handle_submission_routes(string $method, string $path): bool
{
    $pdo = db();

    // POST /api/activity-log (anti-cheating event telemetry)
    if ($method === 'POST' && $path === '/api/activity-log') {
        $user = require_auth();
        $body = read_json();

        $submissionId = (int)($body['submission_id'] ?? 0);
        $eventType = trim((string)($body['event_type'] ?? ''));
        $count = max(1, (int)($body['count'] ?? 1));

        $validEvents = ['tab_switch', 'window_blur', 'paste_attempt', 'copy_attempt', 'cut_attempt', 'right_click'];
        if ($submissionId <= 0 || !in_array($eventType, $validEvents, true)) {
            json_error('Invalid submission_id or event_type', 400);
        }

        // Verify the submission belongs to the current user (if student)
        if ($user['role'] === 'student') {
            $check = $pdo->prepare('SELECT submission_id FROM submissions WHERE submission_id = ? AND student_id = ? LIMIT 1');
            $check->execute([$submissionId, $user['user_id']]);
            if (!$check->fetch()) {
                json_error('Forbidden', 403);
            }
        }

        $stmt = $pdo->prepare('
            INSERT INTO activity_logs (submission_id, event_type, event_count)
            VALUES (?, ?, ?)
            ON DUPLICATE KEY UPDATE event_count = event_count + VALUES(event_count)
        ');
        $stmt->execute([$submissionId, $eventType, $count]);

        json_response(['success' => true]);
        return true;
    }

    // PUT /api/submissions/:id (autosave draft code)
    if ($method === 'PUT' && preg_match('#^/api/submissions/(\d+)$#', $path, $m)) {
        $user = require_role('student');
        $submissionId = (int)$m[1];
        $body = read_json();
        $code = (string)($body['code'] ?? '');

        // Verify submission is in_progress and belongs to student
        $stmt = $pdo->prepare('SELECT status FROM submissions WHERE submission_id = ? AND student_id = ? LIMIT 1');
        $stmt->execute([$submissionId, $user['user_id']]);
        $sub = $stmt->fetch();

        if (!$sub) {
            json_error('Submission not found', 404);
        }

        if ($sub['status'] !== 'in_progress') {
            json_error('This challenge has already been submitted', 400);
        }

        $update = $pdo->prepare('UPDATE submissions SET code = ? WHERE submission_id = ?');
        $update->execute([$code, $submissionId]);

        json_response(['success' => true]);
        return true;
    }

    // POST /api/submissions/:id/submit (final submit & run auto-grader)
    if ($method === 'POST' && preg_match('#^/api/submissions/(\d+)/submit$#', $path, $m)) {
        $user = require_role('student');
        $submissionId = (int)$m[1];
        $body = read_json();
        $code = (string)($body['code'] ?? '');

        // Fetch challenge and verify submission belongs to student
        $stmt = $pdo->prepare('
            SELECT s.submission_id, s.status, s.challenge_id, c.language, c.deadline
            FROM submissions s
            JOIN challenges c ON s.challenge_id = c.challenge_id
            WHERE s.submission_id = ? AND s.student_id = ?
            LIMIT 1
        ');
        $stmt->execute([$submissionId, $user['user_id']]);
        $sub = $stmt->fetch();

        if (!$sub) {
            json_error('Submission not found', 404);
        }

        if ($sub['status'] !== 'in_progress') {
            json_error('This challenge has already been submitted (one attempt allowed)', 400);
        }

        // Fetch all test cases for this challenge
        $tcStmt = $pdo->prepare('
            SELECT test_case_id, input, expected_output
            FROM test_cases
            WHERE challenge_id = ?
            ORDER BY test_case_id ASC
        ');
        $tcStmt->execute([(int)$sub['challenge_id']]);
        $testCases = $tcStmt->fetchAll();

        // Run Docker Sandbox Grader
        $gradeResult = grade_submission($sub['language'], $code, $testCases);

        $finalScore = (int)($gradeResult['final_score'] ?? 0);
        $status = 'graded';

        $pdo->beginTransaction();
        try {
            // Update submission row
            $updateSub = $pdo->prepare('
                UPDATE submissions
                SET code = ?, status = ?, final_score = ?, submitted_at = NOW()
                WHERE submission_id = ?
            ');
            $updateSub->execute([$code, $status, $finalScore, $submissionId]);

            // Clear any prior test results and insert new
            $delOld = $pdo->prepare('DELETE FROM test_results WHERE submission_id = ?');
            $delOld->execute([$submissionId]);

            $insRes = $pdo->prepare('
                INSERT INTO test_results (submission_id, test_case_id, passed)
                VALUES (?, ?, ?)
            ');

            $results = $gradeResult['results'] ?? [];
            foreach ($testCases as $idx => $tc) {
                $passed = !empty($results[$idx]['passed']) ? 1 : 0;
                $insRes->execute([$submissionId, (int)$tc['test_case_id'], $passed]);
            }

            $pdo->commit();

            json_response([
                'success'     => true,
                'final_score' => $finalScore,
                'status'      => $status,
                'results'     => $gradeResult,
            ]);
            return true;
        } catch (Throwable $e) {
            $pdo->rollBack();
            json_error('Failed to save graded submission: ' . $e->getMessage(), 500);
        }
    }

    // GET /api/submissions/:id (detail view with code, test results, activity logs, review)
    if ($method === 'GET' && preg_match('#^/api/submissions/(\d+)$#', $path, $m)) {
        $user = require_auth();
        $submissionId = (int)$m[1];

        $stmt = $pdo->prepare('
            SELECT 
                s.submission_id,
                s.challenge_id,
                s.student_id,
                s.code,
                s.status,
                s.final_score,
                s.submitted_at,
                c.title AS challenge_title,
                c.language,
                r.created_by AS professor_id,
                CONCAT(u.first_name, " ", u.last_name) AS student_name
            FROM submissions s
            JOIN challenges c ON s.challenge_id = c.challenge_id
            JOIN rooms r ON c.room_id = r.room_id
            JOIN users u ON s.student_id = u.user_id
            WHERE s.submission_id = ?
            LIMIT 1
        ');
        $stmt->execute([$submissionId]);
        $sub = $stmt->fetch();

        if (!$sub) {
            json_error('Submission not found', 404);
        }

        // Access check
        $isStudentOwner = ($user['role'] === 'student' && (int)$sub['student_id'] === (int)$user['user_id']);
        $isProfessorOwner = ($user['role'] === 'professor' && (int)$sub['professor_id'] === (int)$user['user_id']);
        $isAdmin = !empty($user['is_admin']);

        if (!$isStudentOwner && !$isProfessorOwner && !$isAdmin) {
            json_error('Forbidden', 403);
        }

        // Fetch test results
        $trStmt = $pdo->prepare('SELECT test_case_id, passed FROM test_results WHERE submission_id = ? ORDER BY test_case_id ASC');
        $trStmt->execute([$submissionId]);
        $testResults = $trStmt->fetchAll();

        // Fetch activity logs
        $actStmt = $pdo->prepare('SELECT event_type, event_count FROM activity_logs WHERE submission_id = ? ORDER BY log_id ASC');
        $actStmt->execute([$submissionId]);
        $activity = $actStmt->fetchAll();

        // Fetch review if exists
        $revStmt = $pdo->prepare('SELECT feedback, reviewed_by FROM reviews WHERE submission_id = ? LIMIT 1');
        $revStmt->execute([$submissionId]);
        $review = $revStmt->fetch() ?: null;

        json_response([
            'submission'   => $sub,
            'test_results' => $testResults,
            'activity'     => $activity,
            'review'       => $review,
        ]);
        return true;
    }

    // GET /api/submissions (professor view - filter by language, status, and academic terms)
    if ($method === 'GET' && $path === '/api/submissions') {
        $user = require_role('professor');

        $language   = trim($_GET['language'] ?? '');
        $status     = trim($_GET['status'] ?? '');
        $roomId     = (int)($_GET['room_id'] ?? 0);
        $schoolYear = trim($_GET['school_year'] ?? '');
        $semester   = trim($_GET['semester'] ?? '');
        $yearLevel  = trim($_GET['year_level'] ?? '');
        $section    = trim($_GET['section'] ?? '');

        $query = '
            SELECT 
                s.submission_id,
                CONCAT(u.first_name, " ", u.last_name) AS student_name,
                c.title AS challenge_title,
                c.language,
                r.name AS room_name,
                r.school_year,
                r.semester,
                r.year_level,
                r.section,
                s.submitted_at,
                s.status,
                s.final_score
            FROM submissions s
            JOIN challenges c ON s.challenge_id = c.challenge_id
            JOIN rooms r ON c.room_id = r.room_id
            JOIN users u ON s.student_id = u.user_id
            WHERE (r.created_by = ? OR ? = 1)
              AND s.status != "in_progress"
        ';
        $params = [$user['user_id'], empty($user['is_admin']) ? 0 : 1];

        if ($roomId > 0) {
            $query .= ' AND r.room_id = ?';
            $params[] = $roomId;
        }
        if ($language !== '') {
            $query .= ' AND c.language = ?';
            $params[] = $language;
        }
        if ($status !== '') {
            $query .= ' AND s.status = ?';
            $params[] = $status;
        }
        if ($schoolYear !== '') {
            $query .= ' AND r.school_year = ?';
            $params[] = $schoolYear;
        }
        if ($semester !== '') {
            $query .= ' AND r.semester = ?';
            $params[] = $semester;
        }
        if ($yearLevel !== '') {
            $query .= ' AND r.year_level = ?';
            $params[] = $yearLevel;
        }
        if ($section !== '') {
            $query .= ' AND r.section = ?';
            $params[] = $section;
        }

        $query .= ' ORDER BY s.submitted_at DESC';

        $stmt = $pdo->prepare($query);
        $stmt->execute($params);

        json_response(['submissions' => $stmt->fetchAll()]);
        return true;
    }

    // POST /api/submissions/:id/review (professor reviews and updates score + feedback)
    if ($method === 'POST' && preg_match('#^/api/submissions/(\d+)/review$#', $path, $m)) {
        $user = require_role('professor');
        $submissionId = (int)$m[1];
        $body = read_json();

        $finalScore = (int)($body['final_score'] ?? 0);
        $feedback = trim((string)($body['feedback'] ?? ''));

        if ($finalScore < 0 || $finalScore > 100) {
            json_error('Score must be between 0 and 100');
        }

        // Verify professor ownership
        $stmt = $pdo->prepare('
            SELECT s.submission_id, r.created_by
            FROM submissions s
            JOIN challenges c ON s.challenge_id = c.challenge_id
            JOIN rooms r ON c.room_id = r.room_id
            WHERE s.submission_id = ?
            LIMIT 1
        ');
        $stmt->execute([$submissionId]);
        $sub = $stmt->fetch();

        if (!$sub) {
            json_error('Submission not found', 404);
        }

        if ((int)$sub['created_by'] !== (int)$user['user_id'] && empty($user['is_admin'])) {
            json_error('Forbidden. You do not manage this room.', 403);
        }

        $pdo->beginTransaction();
        try {
            // Update submission status to 'reviewed' and score
            $upd = $pdo->prepare('UPDATE submissions SET final_score = ?, status = "reviewed" WHERE submission_id = ?');
            $upd->execute([$finalScore, $submissionId]);

            // Upsert review record
            $rev = $pdo->prepare('
                INSERT INTO reviews (submission_id, reviewed_by, feedback)
                VALUES (?, ?, ?)
                ON DUPLICATE KEY UPDATE reviewed_by = VALUES(reviewed_by), feedback = VALUES(feedback)
            ');
            $rev->execute([$submissionId, $user['user_id'], $feedback]);

            $pdo->commit();
            json_response(['success' => true]);
            return true;
        } catch (Throwable $e) {
            $pdo->rollBack();
            json_error('Failed to save review: ' . $e->getMessage(), 500);
        }
    }

    return false;
}
