<?php
declare(strict_types=1);

require_once __DIR__ . '/../db.php';
require_once __DIR__ . '/../response.php';
require_once __DIR__ . '/../auth.php';
require_once __DIR__ . '/../grader.php';

function decode_challenge_rubrics_sub(?string $json): array
{
    if ($json !== null && trim($json) !== '') {
        $decoded = json_decode($json, true);
        if (is_array($decoded) && count($decoded) > 0) {
            return $decoded;
        }
    }
    return DEFAULT_CHALLENGE_RUBRIC;
}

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

        // Verify the submission is visible to this account before accepting telemetry.
        if ($user['role'] === 'student') {
            $check = $pdo->prepare('SELECT submission_id FROM submissions WHERE submission_id = ? AND student_id = ? LIMIT 1');
            $check->execute([$submissionId, $user['user_id']]);
            if (!$check->fetch()) {
                json_error('Forbidden', 403);
            }
        } elseif ($user['role'] === 'professor' && empty($user['is_admin'])) {
            $check = $pdo->prepare('SELECT s.submission_id FROM submissions s JOIN challenges c ON c.challenge_id = s.challenge_id JOIN rooms r ON r.room_id = c.room_id WHERE s.submission_id = ? AND r.created_by = ? AND r.institution_id = ? LIMIT 1');
            $check->execute([$submissionId, $user['user_id'], (int)($user['institution_id'] ?? 0)]);
            if (!$check->fetch()) {
                json_error('Forbidden', 403);
            }
        } elseif ($user['role'] !== 'professor' && empty($user['is_admin'])) {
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

        $update = $pdo->prepare('UPDATE submissions SET code = ? WHERE submission_id = ?');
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
            $submissionId = (int)$mSub[1];
            $stmt = $pdo->prepare('
                SELECT s.submission_id, s.status, s.challenge_id, c.language, c.deadline, c.rubrics_json
                FROM submissions s
                JOIN challenges c ON s.challenge_id = c.challenge_id
                WHERE s.submission_id = ? AND s.student_id = ?
                LIMIT 1
            ');
            $stmt->execute([$submissionId, $user['user_id']]);
            $sub = $stmt->fetch();
        } else {
            $challengeId = (int)$mChal[1];
            $stmt = $pdo->prepare('
                SELECT s.submission_id, s.status, s.challenge_id, c.room_id, c.language, c.deadline, c.rubrics_json
                FROM challenges c
                LEFT JOIN submissions s ON c.challenge_id = s.challenge_id AND s.student_id = ?
                WHERE c.challenge_id = ?
                LIMIT 1
            ');
            $stmt->execute([$user['user_id'], $challengeId]);
            $sub = $stmt->fetch();
            if (!$sub) {
                json_error('Challenge not found', 404);
            }

            // Verify student is enrolled in the room
            $enr = $pdo->prepare('SELECT e.enrollment_id FROM enrollments e JOIN rooms r ON r.room_id = e.room_id WHERE e.room_id = ? AND e.student_id = ? AND r.institution_id = ? LIMIT 1');
            $enr->execute([(int)$sub['room_id'], $user['user_id'], (int)($user['institution_id'] ?? 0)]);
            if (!$enr->fetch()) {
                json_error('You must join this room before submitting solutions', 403);
            }

            if (empty($sub['submission_id'])) {
                // Insert in_progress submission if not existing
                $insSub = $pdo->prepare('INSERT INTO submissions (challenge_id, student_id, code, status) VALUES (?, ?, ?, "in_progress")');
                $insSub->execute([$challengeId, $user['user_id'], $code]);
                $sub['submission_id'] = (int)$pdo->lastInsertId();
                $sub['status'] = 'in_progress';
                $sub['challenge_id'] = $challengeId;
            }
            $submissionId = (int)($sub['submission_id'] ?? 0);
        }

        if (!$sub || $submissionId <= 0) {
            json_error('Submission not found', 404);
        }

        if ($sub['status'] !== 'in_progress') {
            json_error('This challenge has already been submitted (one attempt allowed)', 400);
        }

        // Fetch all test cases (visible + hidden)
        $tcStmt = $pdo->prepare('
            SELECT test_case_id, input, expected_output, is_hidden
            FROM test_cases
            WHERE challenge_id = ?
            ORDER BY test_case_id ASC
        ');
        $tcStmt->execute([(int)$sub['challenge_id']]);
        $testCases = $tcStmt->fetchAll();

        // Run Docker Sandbox Grader with anti-hardcode static analysis
        $gradeResult = grade_submission($sub['language'], $code, $testCases);

        $passedCount = (int)($gradeResult['passed_count'] ?? 0);
        $totalCount  = count($testCases);
        $passRatio   = $totalCount > 0 ? ($passedCount / $totalCount) : 0.0;

        // PHASE 7: Rubrics grading
        $rubrics = decode_challenge_rubrics_sub($sub['rubrics_json'] ?? null);
        $rubricScores = [];
        $calculatedScore = 0;

        foreach ($rubrics as $criterion) {
            $critId = (string)($criterion['id'] ?? 'criterion');
            $maxPts = (int)($criterion['max_points'] ?? 25);
            $isAuto = !empty($criterion['is_auto']);

            if ($isAuto) {
                $score = (int)round($maxPts * $passRatio);
                $rubricScores[$critId] = $score;
                $calculatedScore += $score;
            } else {
                $rubricScores[$critId] = 0; // Awaiting professor review
            }
        }

        $finalScore = max(0, min(100, $calculatedScore));
        $status = 'graded';
        $rubricScoresJson = json_encode($rubricScores, JSON_UNESCAPED_SLASHES);

        $pdo->beginTransaction();
        try {
            $updateSub = $pdo->prepare('
                UPDATE submissions
                SET code = ?, status = ?, final_score = ?, rubric_scores_json = ?, submitted_at = NOW()
                WHERE submission_id = ?
            ');
            $updateSub->execute([$code, $status, $finalScore, $rubricScoresJson, $submissionId]);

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

            // Mask hidden test cases in response returned to student
            $maskedResults = [];
            $hiddenCount = 1;
            foreach ($results as $idx => $r) {
                $tc = $testCases[$idx] ?? null;
                $isHidden = $tc && (int)($tc['is_hidden'] ?? 0) === 1;
                if ($isHidden) {
                    $tcPassed = !empty($r['passed']);
                    $maskedResults[] = [
                        'test_index'      => $idx + 1,
                        'is_hidden'       => 1,
                        'passed'          => $tcPassed,
                        'status'          => $tcPassed ? 'passed' : 'wrong_answer',
                        'label'           => "Hidden Test Case #{$hiddenCount}",
                        'input'           => '[Hidden Test Case]',
                        'expected_output' => '[Hidden Test Case]',
                        'actual_output'   => $tcPassed ? '[Hidden Test Case Passed]' : '[Hidden Test Case Failed]',
                        'stderr'          => '',
                        'exit_code'       => $tcPassed ? 0 : 1,
                    ];
                    $hiddenCount++;
                } else {
                    $r['is_hidden'] = 0;
                    $r['label'] = 'Sample Test Case';
                    $maskedResults[] = $r;
                }
            }
            $gradeResult['results'] = $maskedResults;

            json_response([
                'success'       => true,
                'final_score'   => $finalScore,
                'status'        => $status,
                'rubric_scores' => $rubricScores,
                'results'       => $gradeResult,
            ]);
            return true;
        } catch (Throwable $e) {
            $pdo->rollBack();
            json_error('Failed to save graded submission: ' . $e->getMessage(), 500);
        }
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
            SELECT s.submission_id, s.final_score, s.rubric_scores_json, r.created_by, r.institution_id, c.rubrics_json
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

        if (empty($user['is_admin']) && ((int)$sub['created_by'] !== (int)$user['user_id'] || (int)$sub['institution_id'] !== (int)($user['institution_id'] ?? 0))) {
            json_error('Forbidden. You do not manage this room.', 403);
        }

        $feedback = trim((string)($body['feedback'] ?? ''));
        $rubricScores = $body['rubric_scores'] ?? null;
        $scoreInput = $body['score'] ?? $body['final_score'] ?? null;

        if (is_array($rubricScores)) {
            $rubricScoresJson = json_encode($rubricScores, JSON_UNESCAPED_SLASHES);
            $finalScore = $scoreInput !== null ? (int)$scoreInput : array_sum($rubricScores);
        } else {
            $rubricScoresJson = $sub['rubric_scores_json'];
            $finalScore = $scoreInput !== null ? (int)$scoreInput : (int)$sub['final_score'];
        }

        $finalScore = max(0, min(100, $finalScore));

        $pdo->beginTransaction();
        try {
            $upd = $pdo->prepare('
                UPDATE submissions
                SET final_score = ?, rubric_scores_json = ?, status = "reviewed"
                WHERE submission_id = ?
            ');
            $upd->execute([$finalScore, $rubricScoresJson, $submissionId]);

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
                'final_score'   => $finalScore,
                'rubric_scores' => is_array($rubricScores) ? $rubricScores : json_decode((string)$rubricScoresJson, true),
                'feedback'      => $feedback,
            ]);
            return true;
        } catch (Throwable $e) {
            $pdo->rollBack();
            json_error('Failed to save grade/review: ' . $e->getMessage(), 500);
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
                s.final_score,
                s.rubric_scores_json,
                s.submitted_at,
                c.title AS challenge_title,
                c.language,
                c.rubrics_json,
                r.created_by AS professor_id,
                r.institution_id,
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
        $isProfessorOwner = ($user['role'] === 'professor' && (int)$sub['professor_id'] === (int)$user['user_id'] && (int)$sub['institution_id'] === (int)($user['institution_id'] ?? 0));
        $isAdmin = !empty($user['is_admin']);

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

        $sub['rubric_scores'] = json_decode((string)($sub['rubric_scores_json'] ?? '{}'), true) ?: [];
        $rubrics = decode_challenge_rubrics_sub($sub['rubrics_json'] ?? null);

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
        $schoolYear = trim($_GET['school_year'] ?? '');
        $semester   = trim($_GET['semester'] ?? '');
        $yearLevel  = trim($_GET['year_level'] ?? '');
        $section    = trim($_GET['section'] ?? '');
        $program    = trim($_GET['program'] ?? '');

        $query = '
            SELECT 
                s.submission_id,
                CONCAT(u.first_name, " ", u.last_name) AS student_name,
                u.program AS student_program,
                c.title AS challenge_title,
                c.language,
                r.name AS room_name,
                r.program AS room_program,
                r.subject_code,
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
        if ($program !== '') {
            $query .= ' AND (r.program = ? OR u.program = ?)';
            $params[] = $program;
            $params[] = $program;
        }

        $query .= ' ORDER BY s.submitted_at DESC';

        $stmt = $pdo->prepare($query);
        $stmt->execute($params);

        json_response(['submissions' => $stmt->fetchAll()]);
        return true;
    }

    return false;
}
