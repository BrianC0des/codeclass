<?php
declare(strict_types=1);

require_once __DIR__ . '/../db.php';
require_once __DIR__ . '/../response.php';
require_once __DIR__ . '/../auth.php';
require_once __DIR__ . '/../grader.php';
require_once __DIR__ . '/../rubrics.php';
require_once __DIR__ . '/../challenge_access.php';

function handle_submission_routes(string $method, string $path): bool
{
    $pdo = db();

    // POST /api/activity-log (anti-cheating event telemetry)
    if ($method === 'POST' && $path === '/api/activity-log') {
        $user = require_auth();
        $body = read_json();

        $submissionId = (int)($body['submission_id'] ?? 0);
        $eventType = trim((string)($body['event_type'] ?? ''));
        $count = max(1, min(100, (int)($body['count'] ?? 1)));

        $validEvents = ['tab_switch', 'window_blur', 'paste_attempt', 'copy_attempt', 'cut_attempt', 'right_click'];
        if ($submissionId <= 0 || !in_array($eventType, $validEvents, true)) {
            json_error('Invalid submission_id or event_type', 400);
        }

        // Verify the submission is visible to this account before accepting telemetry.
        if ($user['role'] === 'student') {
            $check = $pdo->prepare('SELECT submission_id FROM submissions WHERE submission_id = ? AND student_id = ? AND status = "in_progress" LIMIT 1');
            $check->execute([$submissionId, $user['user_id']]);
            if (!$check->fetch()) {
                json_error('Forbidden', 403);
            }
        } elseif ($user['role'] === 'professor') {
            $check = $pdo->prepare('SELECT s.submission_id FROM submissions s JOIN challenges c ON c.challenge_id = s.challenge_id JOIN rooms r ON r.room_id = c.room_id WHERE s.submission_id = ? AND r.professor_id = ? LIMIT 1');
            $check->execute([$submissionId, $user['user_id']]);
            if (!$check->fetch()) {
                json_error('Forbidden', 403);
            }
        } else {
            json_error('Forbidden', 403);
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

        if (strlen($code) > GRADER_MAX_CODE_BYTES) {
            json_error('Source code is too large (limit 64 KB).');
        }
        $update = $pdo->prepare('UPDATE submissions SET code = ? WHERE submission_id = ? AND status = "in_progress"');
        $update->execute([$code, $submissionId]);

        json_response(['success' => true]);
        return true;
    }

    // POST /api/submissions/:id/submit OR POST /api/challenges/:id/submit (PHASE 3 & 7)
    $isSubSubmit = ($method === 'POST' && preg_match('#^/api/submissions/(\d+)/submit$#', $path, $mSub));
    $isChalSubmit = ($method === 'POST' && preg_match('#^/api/challenges/(\d+)/submit$#', $path, $mChal));

    if ($isSubSubmit || $isChalSubmit) {
        $user = require_role('student');
        $body = read_json();
        $code = (string)($body['code'] ?? '');

        if ($isSubSubmit) {
            $own = $pdo->prepare('SELECT challenge_id FROM submissions WHERE submission_id = ? AND student_id = ?');
            $own->execute([(int)$mSub[1], $user['user_id']]);
            $challengeId = (int)$own->fetchColumn();
            if ($challengeId === 0) {
                json_error('Submission not found', 404);
            }
        } else {
            $challengeId = (int)$mChal[1];
        }
        $challenge = challenge_for_user($pdo, $user, $challengeId);
        require_unlocked($challenge);
        if (trim($code) === '') {
            json_error('Write your solution before submitting.');
        }
        if (strlen($code) > GRADER_MAX_CODE_BYTES) {
            json_error('Source code is too large (limit 64 KB).');
        }

        $lock = begin_code_run($user); // also makes a double click submit once
        $pdo->prepare('INSERT IGNORE INTO submissions (challenge_id, student_id, code, status) VALUES (?, ?, ?, "in_progress")')
            ->execute([$challengeId, $user['user_id'], $code]);
        $stmt = $pdo->prepare('SELECT submission_id, status FROM submissions WHERE challenge_id = ? AND student_id = ?');
        $stmt->execute([$challengeId, $user['user_id']]);
        $sub = $stmt->fetch();
        $submissionId = (int)$sub['submission_id'];
        if ($sub['status'] !== 'in_progress') {
            json_error('You already submitted this challenge.', 409);
        }
        // Save first: whatever happens to the grader, the student's work is kept.
        $pdo->prepare('UPDATE submissions SET code = ? WHERE submission_id = ?')->execute([$code, $submissionId]);
        $submittedAt = date('Y-m-d H:i:s');

        $tcStmt = $pdo->prepare('SELECT test_case_id, input, expected_output FROM test_cases WHERE challenge_id = ? ORDER BY test_case_id');
        $tcStmt->execute([$challengeId]);
        $testCases = $tcStmt->fetchAll();

        $grade = grade_submission($challenge['language'], $code, $testCases);
        if ($grade['status'] === 'error') {
            // A grader outage must not cost the student their only attempt.
            json_error($grade['error_message'], 503);
        }

        $ratio = $testCases !== [] ? $grade['passed_count'] / count($testCases) : 0.0;
        $scores = rubric_auto_scores($challenge['rubrics'], $ratio);
        [$autoScore] = rubric_split($challenge['rubrics'], $scores);
        $finalScore = $autoScore; // provisional until the professor reviews the manual criteria

        // Lifecycle in_progress -> submitted -> graded, recorded together (the DB refuses any skipped step).
        $pdo->beginTransaction();
        try {
            $pdo->prepare('UPDATE submissions SET status = "submitted", submitted_at = ? WHERE submission_id = ? AND status = "in_progress"')
                ->execute([$submittedAt, $submissionId]);
            $insRes = $pdo->prepare('INSERT INTO test_results (submission_id, test_case_id, challenge_id, passed) VALUES (?, ?, ?, ?)');
            foreach ($testCases as $i => $tc) {
                $insRes->execute([$submissionId, (int)$tc['test_case_id'], $challengeId, !empty($grade['results'][$i]['passed']) ? 1 : 0]);
            }
            $pdo->prepare('
                UPDATE submissions
                SET status = "graded", auto_score = ?, final_score = ?, rubric_scores_json = ?, compile_error = ?
                WHERE submission_id = ?
            ')->execute([
                $autoScore,
                $finalScore,
                json_encode($scores, JSON_FORCE_OBJECT),
                $grade['status'] === 'compile_error' ? $grade['error_message'] : null,
                $submissionId,
            ]);
            $pdo->commit();
        } catch (Throwable $e) {
            $pdo->rollBack();
            throw $e;
        }
        fclose($lock);
        json_response([
            'submission_id'  => $submissionId,
            'status'         => 'graded',
            'final_score'    => $finalScore,
            'pending_points' => rubric_pending_points($challenge['rubrics'], 'graded'),
            'passed'         => $grade['passed_count'],
            'total'          => count($testCases),
        ]);
    }

    // POST /api/submissions/:id/grade OR POST /api/submissions/:id/review (PHASE 7: Professor rubric evaluation)
    $isGradeReq = ($method === 'POST' && preg_match('#^/api/submissions/(\d+)/grade$#', $path, $mGrade));
    $isReviewReq = ($method === 'POST' && preg_match('#^/api/submissions/(\d+)/review$#', $path, $mRev));

    if ($isGradeReq || $isReviewReq) {
        $user = require_role('professor');
        $submissionId = (int)($isGradeReq ? $mGrade[1] : $mRev[1]);
        $body = read_json();

        // Verify professor ownership
        $stmt = $pdo->prepare('
            SELECT s.submission_id, s.status, s.final_score, s.rubric_scores_json, r.professor_id, c.rubrics_json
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

        if (!is_room_manager($user, $sub)) {
            json_error('Forbidden. You do not manage this room.', 403);
        }

        $feedback = trim((string)($body['feedback'] ?? ''));
        if ($sub['status'] === 'in_progress') {
            json_error('This student has not submitted yet.', 409);
        }

        // The total always comes from the criteria, so the score and its breakdown cannot disagree.
        $rubrics = rubric_decode($sub['rubrics_json']);
        $rubricScores = rubric_clean_scores($rubrics, $body['rubric_scores'] ?? null);
        $missing = array_filter($rubrics, static fn ($c) => !isset($rubricScores[$c['id']]));
        if ($missing !== []) {
            json_error('Score every criterion first. Missing: ' . implode(', ', array_column($missing, 'criterion')) . '.');
        }
        if (mb_strlen($feedback) > 10000) {
            json_error('Feedback must be at most 10,000 characters');
        }
        [$autoScore, $manualScore] = rubric_split($rubrics, $rubricScores);
        $finalScore = min(100, $autoScore + $manualScore);
        $rubricScoresJson = json_encode($rubricScores, JSON_FORCE_OBJECT);

        $pdo->beginTransaction();
        try {
            $upd = $pdo->prepare('
                UPDATE submissions
                SET auto_score = ?, manual_score = ?, final_score = ?, rubric_scores_json = ?, status = "reviewed"
                WHERE submission_id = ?
            ');
            $upd->execute([$autoScore, $manualScore, $finalScore, $rubricScoresJson, $submissionId]);

            $rev = $pdo->prepare('
                INSERT INTO reviews (submission_id, reviewed_by, feedback)
                VALUES (?, ?, ?)
                ON DUPLICATE KEY UPDATE reviewed_by = VALUES(reviewed_by), feedback = VALUES(feedback)
            ');
            $rev->execute([$submissionId, $user['user_id'], $feedback]);

            $pdo->commit();
            json_response([
                'success'       => true,
                'submission_id' => $submissionId,
                'auto_score'    => $autoScore,
                'manual_score'  => $manualScore,
                'final_score'   => $finalScore,
                'rubric_scores' => $rubricScores,
                'feedback'      => $feedback,
            ]);
            return true;
        } catch (Throwable $e) {
            $pdo->rollBack();
            error_log((string)$e);
            json_error('The grade could not be saved. Try again.', 500);
        }
    }

    // GET /api/submissions/:id (detail view with code, test results, activity logs, rubrics, review)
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
                s.auto_score,
                s.manual_score,
                s.final_score,
                s.rubric_scores_json,
                s.compile_error,
                s.submitted_at,
                c.deadline,
                c.room_id,
                r.name AS room_name,
                u.student_number,
                c.title AS challenge_title,
                c.language,
                c.rubrics_json,
                r.professor_id,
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
        $isAdmin = false; // admins never see submissions

        if (!$isStudentOwner && !$isProfessorOwner && !$isAdmin) {
            json_error('Forbidden', 403);
        }

        // Fetch test results + test cases metadata
        $trStmt = $pdo->prepare('
            SELECT tr.test_case_id, tr.passed, tc.is_hidden, tc.input, tc.expected_output
            FROM test_results tr
            JOIN test_cases tc ON tr.test_case_id = tc.test_case_id
            WHERE tr.submission_id = ?
            ORDER BY tr.test_case_id ASC
        ');
        $trStmt->execute([$submissionId]);
        $rawResults = $trStmt->fetchAll();

        $testResults = [];
        $hiddenIdx = 1;
        foreach ($rawResults as $r) {
            $isHidden = (int)($r['is_hidden'] ?? 0) === 1;
            if ($isStudentOwner && $isHidden) {
                $testResults[] = [
                    'test_case_id'    => (int)$r['test_case_id'],
                    'passed'          => (bool)$r['passed'],
                    'is_hidden'       => 1,
                    'label'           => "Hidden Test Case #{$hiddenIdx}",
                    'input'           => '[Hidden Test Case]',
                    'expected_output' => '[Hidden Test Case]',
                ];
                $hiddenIdx++;
            } else {
                $testResults[] = [
                    'test_case_id'    => (int)$r['test_case_id'],
                    'passed'          => (bool)$r['passed'],
                    'is_hidden'       => $isHidden ? 1 : 0,
                    'label'           => $isHidden ? "Hidden Test Case #{$hiddenIdx}" : "Sample Test Case",
                    'input'           => $r['input'],
                    'expected_output' => $r['expected_output'],
                ];
                if ($isHidden) {
                    $hiddenIdx++;
                }
            }
        }

        // Fetch activity logs
        $actStmt = $pdo->prepare('SELECT event_type, event_count FROM activity_logs WHERE submission_id = ? ORDER BY log_id ASC');
        $actStmt->execute([$submissionId]);
        $activity = $actStmt->fetchAll();

        // Fetch review if exists
        $revStmt = $pdo->prepare('SELECT feedback, reviewed_by FROM reviews WHERE submission_id = ? LIMIT 1');
        $revStmt->execute([$submissionId]);
        $review = $revStmt->fetch() ?: null;

        $rubrics = rubric_decode($sub['rubrics_json']);
        $sub['rubric_scores'] = (object)rubric_clean_scores($rubrics, json_decode((string)$sub['rubric_scores_json'], true));
        $sub['pending_points'] = rubric_pending_points($rubrics, $sub['status']);
        $sub['is_late'] = $sub['submitted_at'] !== null && $sub['submitted_at'] > $sub['deadline'];
        unset($sub['rubrics_json'], $sub['rubric_scores_json']);

        json_response([
            'submission'   => $sub,
            'rubrics'      => $rubrics,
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
        $termId     = (int)($_GET['term_id'] ?? 0);
        $sectionId  = (int)($_GET['section_id'] ?? 0);

        $query = '
            SELECT 
                s.submission_id,
                CONCAT(u.first_name, " ", u.last_name) AS student_name,
                u.student_number,
                c.title AS challenge_title,
                c.language,
                r.room_id,
                r.name AS room_name,
                r.subject_code,
                t.term_id,
                t.school_year,
                t.semester,
                sec.section_id,
                CONCAT(p.code, " ", sec.name) AS section_label,
                s.submitted_at,
                s.status,
                s.auto_score,
                s.manual_score,
                s.final_score,
                (s.submitted_at > c.deadline) AS is_late,
                (SELECT COUNT(*) FROM test_results tr WHERE tr.submission_id = s.submission_id) AS total_count,
                (SELECT COALESCE(SUM(tr.passed), 0) FROM test_results tr WHERE tr.submission_id = s.submission_id) AS passed_count
            FROM submissions s
            JOIN challenges c ON s.challenge_id = c.challenge_id
            JOIN rooms r ON c.room_id = r.room_id
            JOIN users u ON s.student_id = u.user_id
            JOIN section_offerings o ON o.offering_id = r.offering_id
            JOIN sections sec ON sec.section_id = o.section_id
            JOIN programs p ON p.program_id = sec.program_id
            JOIN academic_terms t ON t.term_id = o.term_id
            WHERE r.professor_id = ?
              AND s.status != "in_progress"
        ';
        $params = [$user['user_id']];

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
        if ($termId > 0) {
            $query .= ' AND t.term_id = ?';
            $params[] = $termId;
        }
        if ($sectionId > 0) {
            $query .= ' AND sec.section_id = ?';
            $params[] = $sectionId;
        }

        $query .= ' ORDER BY s.submitted_at DESC';

        $stmt = $pdo->prepare($query);
        $stmt->execute($params);

        json_response(['submissions' => $stmt->fetchAll()]);
        return true;
    }

    return false;
}
