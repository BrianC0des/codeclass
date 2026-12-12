<?php
declare(strict_types=1);

require_once __DIR__ . '/../db.php';
require_once __DIR__ . '/../response.php';
require_once __DIR__ . '/../auth.php';
require_once __DIR__ . '/../grader.php';

function decode_challenge_rubrics(?string $json): array
{
    if ($json !== null && trim($json) !== '') {
        $decoded = json_decode($json, true);
        if (is_array($decoded) && count($decoded) > 0) {
            return $decoded;
        }
    }
    return DEFAULT_CHALLENGE_RUBRIC;
}

function handle_challenge_routes(string $method, string $path): bool
{
    $pdo = db();

    // POST /api/challenges or POST /api/rooms/:id/challenges (create challenge + test cases)
    $isCreateChallenge = ($method === 'POST' && $path === '/api/challenges');
    $isCreateRoomChallenge = ($method === 'POST' && preg_match('#^/api/rooms/(\d+)/challenges$#', $path, $mRoom));

    if ($isCreateChallenge || $isCreateRoomChallenge) {
        $user = require_role('professor');
        $body = read_json();

        $roomId = $isCreateRoomChallenge ? (int)$mRoom[1] : (int)($body['room_id'] ?? 0);
        $title = trim($body['title'] ?? '');
        $description = trim($body['description'] ?? '');
        $language = trim($body['language'] ?? 'Python');
        $difficulty = trim($body['difficulty'] ?? 'Medium');
        $starterCode = isset($body['starter_code']) ? (string)$body['starter_code'] : null;
        $deadline = trim($body['deadline'] ?? '');
        $testCases = $body['test_cases'] ?? [];
        $targetSection = trim($body['target_section'] ?? 'ALL');
        $startsAt = isset($body['starts_at']) && trim($body['starts_at']) !== '' ? trim($body['starts_at']) : null;

        $validDifficulties = ['Easy', 'Medium', 'Hard'];
        if (!in_array($difficulty, $validDifficulties, true)) {
            $difficulty = 'Medium';
        }

        if ($roomId <= 0 || $title === '' || $description === '' || $language === '' || $deadline === '') {
            json_error('All fields (room, title, description, language, deadline) are required');
        }

        if (!in_array($language, ['C++', 'Python', 'Java'], true)) {
            json_error('Invalid language. Must be C++, Python, or Java');
        }

        if (!is_array($testCases) || count($testCases) === 0) {
            json_error('At least one test case is required');
        }

        // Verify room ownership
        $roomStmt = $pdo->prepare('SELECT room_id FROM rooms WHERE room_id = ? AND created_by = ? AND institution_id = ? LIMIT 1');
        $roomStmt->execute([$roomId, $user['user_id'], (int)($user['institution_id'] ?? 0)]);
        if (!$roomStmt->fetch() && empty($user['is_admin'])) {
            json_error('Forbidden. You do not own this room.', 403);
        }

        // Validate deadline format
        $ts = strtotime($deadline);
        if ($ts === false) {
            json_error('Invalid deadline datetime format');
        }
        $formattedDeadline = date('Y-m-d H:i:s', $ts);

        // Validate & format starts_at
        $formattedStartsAt = null;
        if ($startsAt !== null) {
            $tsStart = strtotime($startsAt);
            if ($tsStart === false) {
                json_error('Invalid starts_at datetime format');
            }
            $formattedStartsAt = date('Y-m-d H:i:s', $tsStart);
        }

        // Normalize target_section
        if ($targetSection === '' || strtoupper($targetSection) === 'ALL') {
            $targetSection = 'ALL';
        }

        // Process rubrics
        $rubrics = $body['rubrics'] ?? $body['rubric'] ?? null;
        if (empty($rubrics)) {
            $rubricsJson = json_encode(DEFAULT_CHALLENGE_RUBRIC, JSON_UNESCAPED_SLASHES);
        } else {
            $rubricsJson = is_string($rubrics) ? $rubrics : json_encode($rubrics, JSON_UNESCAPED_SLASHES);
        }

        $pdo->beginTransaction();
        try {
            $chalStmt = $pdo->prepare('
                INSERT INTO challenges (room_id, title, description, language, difficulty, starter_code, deadline, rubrics_json, target_section, starts_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ');
            $chalStmt->execute([$roomId, $title, $description, $language, $difficulty, $starterCode, $formattedDeadline, $rubricsJson, $targetSection, $formattedStartsAt]);
            $challengeId = (int)$pdo->lastInsertId();

            $tcStmt = $pdo->prepare('
                INSERT INTO test_cases (challenge_id, input, expected_output, is_hidden)
                VALUES (?, ?, ?, ?)
            ');
            foreach ($testCases as $tc) {
                $input = (string)($tc['input'] ?? '');
                $expected = (string)($tc['expected_output'] ?? '');
                $isHidden = !empty($tc['is_hidden']) ? 1 : 0;
                $tcStmt->execute([$challengeId, $input, $expected, $isHidden]);
            }

            $pdo->commit();
            json_response([
                'challenge' => [
                    'challenge_id'   => $challengeId,
                    'room_id'        => $roomId,
                    'title'          => $title,
                    'language'       => $language,
                    'difficulty'     => $difficulty,
                    'starter_code'   => $starterCode,
                    'deadline'       => $formattedDeadline,
                    'target_section' => $targetSection,
                    'starts_at'      => $formattedStartsAt,
                    'rubrics'        => decode_challenge_rubrics($rubricsJson),
                ]
            ], 201);
            return true;
        } catch (Throwable $e) {
            $pdo->rollBack();
            json_error('Failed to create challenge: ' . $e->getMessage(), 500);
        }
    }

    // PUT /api/challenges/:id (update challenge + test cases + rubrics)
    if ($method === 'PUT' && preg_match('#^/api/challenges/(\d+)$#', $path, $m)) {
        $user = require_role('professor');
        $challengeId = (int)$m[1];
        $body = read_json();

        $stmt = $pdo->prepare('
            SELECT c.*, r.created_by, r.institution_id
            FROM challenges c
            JOIN rooms r ON c.room_id = r.room_id
            WHERE c.challenge_id = ?
            LIMIT 1
        ');
        $stmt->execute([$challengeId]);
        $challenge = $stmt->fetch();
        if (!$challenge) {
            json_error('Challenge not found', 404);
        }

        if (empty($user['is_admin']) && ((int)$challenge['created_by'] !== (int)$user['user_id'] || (int)$challenge['institution_id'] !== (int)($user['institution_id'] ?? 0))) {
            json_error('Forbidden. You do not manage this challenge.', 403);
        }

        $title = trim($body['title'] ?? $challenge['title']);
        $description = trim($body['description'] ?? $challenge['description']);
        $language = trim($body['language'] ?? $challenge['language']);
        $difficulty = trim($body['difficulty'] ?? $challenge['difficulty'] ?? 'Medium');
        $starterCode = isset($body['starter_code']) ? (string)$body['starter_code'] : ($challenge['starter_code'] ?? null);

        if (!in_array($language, ['C++', 'Python', 'Java'], true)) {
            $language = $challenge['language'];
        }

        $deadline = $challenge['deadline'];
        if (!empty($body['deadline'])) {
            $ts = strtotime($body['deadline']);
            if ($ts !== false) {
                $deadline = date('Y-m-d H:i:s', $ts);
            }
        }

        $rubricsJson = $challenge['rubrics_json'];
        if (isset($body['rubrics'])) {
            $rubricsJson = is_string($body['rubrics']) ? $body['rubrics'] : json_encode($body['rubrics'], JSON_UNESCAPED_SLASHES);
        }

        $pdo->beginTransaction();
        try {
            $upd = $pdo->prepare('
                UPDATE challenges
                SET title = ?, description = ?, language = ?, difficulty = ?, starter_code = ?, deadline = ?, rubrics_json = ?
                WHERE challenge_id = ?
            ');
            $upd->execute([$title, $description, $language, $difficulty, $starterCode, $deadline, $rubricsJson, $challengeId]);

            if (isset($body['test_cases']) && is_array($body['test_cases'])) {
                $pdo->prepare('DELETE FROM test_cases WHERE challenge_id = ?')->execute([$challengeId]);
                $tcStmt = $pdo->prepare('INSERT INTO test_cases (challenge_id, input, expected_output, is_hidden) VALUES (?, ?, ?, ?)');
                foreach ($body['test_cases'] as $tc) {
                    $tcStmt->execute([
                        $challengeId,
                        (string)($tc['input'] ?? ''),
                        (string)($tc['expected_output'] ?? ''),
                        !empty($tc['is_hidden']) ? 1 : 0
                    ]);
                }
            }

            $pdo->commit();
            json_response([
                'challenge' => [
                    'challenge_id' => $challengeId,
                    'title'        => $title,
                    'description'  => $description,
                    'language'     => $language,
                    'difficulty'   => $difficulty,
                    'starter_code' => $starterCode,
                    'deadline'     => $deadline,
                    'rubrics'      => decode_challenge_rubrics($rubricsJson),
                ]
            ]);
            return true;
        } catch (Throwable $e) {
            $pdo->rollBack();
            json_error('Failed to update challenge: ' . $e->getMessage(), 500);
        }
    }

    // DELETE /api/challenges/:id (professor deletes an owned challenge and its dependent records)
    if ($method === 'DELETE' && preg_match('#^/api/challenges/(\\d+)$#', $path, $m)) {
        $user = require_role('professor');
        $challengeId = (int)$m[1];

        $stmt = $pdo->prepare('
            SELECT c.challenge_id, c.title, r.created_by, r.institution_id
            FROM challenges c
            JOIN rooms r ON r.room_id = c.room_id
            WHERE c.challenge_id = ?
            LIMIT 1
        ');
        $stmt->execute([$challengeId]);
        $challenge = $stmt->fetch();
        if (!$challenge) {
            json_error('Challenge not found', 404);
        }
        if (empty($user['is_admin']) && ((int)$challenge['created_by'] !== (int)$user['user_id'] || (int)$challenge['institution_id'] !== (int)($user['institution_id'] ?? 0))) {
            json_error('Forbidden. You do not manage this challenge.', 403);
        }

        // Schema foreign keys cascade test cases, submissions, reviews, and activity records.
        $delete = $pdo->prepare('DELETE FROM challenges WHERE challenge_id = ?');
        $delete->execute([$challengeId]);
        json_response(['success' => true, 'deleted_challenge_id' => $challengeId]);
        return true;
    }

    // POST /api/challenges/:id/run (PHASE 3 & 7: Live Dry-Run without saving submission)
    if ($method === 'POST' && preg_match('#^/api/challenges/(\d+)/run$#', $path, $m)) {
        $user = require_auth();
        $challengeId = (int)$m[1];
        $body = read_json();

        $stmt = $pdo->prepare('
            SELECT c.challenge_id, c.room_id, c.title, c.language, r.created_by, r.institution_id
            FROM challenges c
            JOIN rooms r ON r.room_id = c.room_id
            WHERE c.challenge_id = ?
            LIMIT 1
        ');
        $stmt->execute([$challengeId]);
        $challenge = $stmt->fetch();
        if (!$challenge) {
            json_error('Challenge not found', 404);
        }

        // Enforce tenant enrollment for students and room ownership for professors.
        if ($user['role'] === 'student') {
            $enr = $pdo->prepare('SELECT e.enrollment_id FROM enrollments e JOIN rooms r ON r.room_id = e.room_id WHERE e.room_id = ? AND e.student_id = ? AND r.institution_id = ? LIMIT 1');
            $enr->execute([(int)$challenge['room_id'], $user['user_id'], (int)($user['institution_id'] ?? 0)]);
            if (!$enr->fetch()) {
                json_error('You must join a room in your institution to test code', 403);
            }
        } elseif (empty($user['is_admin']) && ((int)$challenge['created_by'] !== (int)$user['user_id'] || (int)$challenge['institution_id'] !== (int)($user['institution_id'] ?? 0))) {
            json_error('Forbidden. You do not manage this challenge.', 403);
        }

        $code = (string)($body['code'] ?? '');
        $customInput = isset($body['custom_input']) ? (string)$body['custom_input'] : null;

        // Fetch visible sample test cases (is_hidden = 0)
        $tcStmt = $pdo->prepare('
            SELECT test_case_id, input, expected_output, is_hidden
            FROM test_cases
            WHERE challenge_id = ? AND is_hidden = 0
            ORDER BY test_case_id ASC
        ');
        $tcStmt->execute([$challengeId]);
        $sampleCases = $tcStmt->fetchAll();

        // Fallback to first 2 test cases if none marked visible
        if (empty($sampleCases)) {
            $tcStmtAll = $pdo->prepare('SELECT test_case_id, input, expected_output, is_hidden FROM test_cases WHERE challenge_id = ? ORDER BY test_case_id ASC LIMIT 2');
            $tcStmtAll->execute([$challengeId]);
            $sampleCases = $tcStmtAll->fetchAll();
        }

        $casesToRun = [];
        foreach ($sampleCases as $sc) {
            $casesToRun[] = [
                'input'           => (string)$sc['input'],
                'expected_output' => (string)$sc['expected_output'],
            ];
        }

        $gradeResult = grade_submission($challenge['language'], $code, $casesToRun);
        $hardcodeWarning = detect_hardcoded_output($code, $challenge['language'], $sampleCases);

        // Surface compile errors so the frontend never swallows them
        $compileError = null;
        if (($gradeResult['status'] ?? '') === 'compile_error') {
            $compileError = $gradeResult['error_message'] ?? null;
        }

        $results = $gradeResult['results'] ?? [];

        // Terminal output from custom_input run (stdout/stderr/exit_code/time_ms)
        $customStdout   = null;
        $customStderr   = null;
        $customExitCode = null;
        $customTimeMs   = null;

        // If custom_input is provided, run once against custom_input
        if ($customInput !== null && trim($customInput) !== '') {
            $customGrade = grade_submission($challenge['language'], $code, [
                ['input' => $customInput, 'expected_output' => '']
            ]);
            $customRow = $customGrade['results'][0] ?? null;
            if ($customRow) {
                $customStdout   = $customRow['actual_output'] ?? null;
                $customStderr   = $customRow['stderr'] ?? null;
                $customExitCode = $customRow['exit_code'] ?? null;
                $customTimeMs   = $customRow['time_ms'] ?? null;
            }
            // Also surface compile error from custom run if the main run didn't have one
            if ($compileError === null && ($customGrade['status'] ?? '') === 'compile_error') {
                $compileError = $customGrade['error_message'] ?? null;
            }
        }

        // If no custom_input was provided, show first sample test's stdout in the terminal view
        if ($customStdout === null && !empty($results[0])) {
            $customStdout   = $results[0]['actual_output'] ?? null;
            $customStderr   = $results[0]['stderr'] ?? null;
            $customExitCode = $results[0]['exit_code'] ?? 0;
            $customTimeMs   = $results[0]['time_ms'] ?? null;
        }

        $passedCount = $gradeResult['passed_count'] ?? 0;
        $totalCount  = count($sampleCases);

        json_response([
            'success'          => ($compileError === null),
            'stdout'           => $customStdout,
            'stderr'           => $customStderr,
            'compile_error'    => $compileError,
            'exit_code'        => $customExitCode,
            'time_ms'          => $customTimeMs,
            'results'          => $results,
            'passed_count'     => $passedCount,
            'total_count'      => $totalCount,
            'hardcode_warning' => $hardcodeWarning ?? ($gradeResult['hardcode_warning'] ?? null),
        ]);
        return true;
    }

    // GET /api/challenges/:id
    if ($method === 'GET' && preg_match('#^/api/challenges/(\d+)$#', $path, $m)) {
        $user = require_auth();
        $challengeId = (int)$m[1];

        $stmt = $pdo->prepare('
            SELECT c.challenge_id, c.room_id, c.title, c.description, c.language, c.difficulty, c.starter_code, c.deadline, c.rubrics_json,
                   c.target_section, c.starts_at,
                   r.created_by, r.institution_id, r.name AS room_name
            FROM challenges c
            JOIN rooms r ON c.room_id = r.room_id
            WHERE c.challenge_id = ?
            LIMIT 1
        ');
        $stmt->execute([$challengeId]);
        $challenge = $stmt->fetch();

        if (!$challenge) {
            json_error('Challenge not found', 404);
        }

        if ($user['role'] !== 'student' && empty($user['is_admin']) && ((int)$challenge['created_by'] !== (int)$user['user_id'] || (int)$challenge['institution_id'] !== (int)($user['institution_id'] ?? 0))) {
            json_error('Forbidden. You do not manage this challenge.', 403);
        }

        $challenge['rubrics'] = decode_challenge_rubrics($challenge['rubrics_json']);

        // Student flow: verify tenant enrollment and get/create in_progress submission
        if ($user['role'] === 'student') {
            $enr = $pdo->prepare('SELECT e.enrollment_id FROM enrollments e JOIN rooms r ON r.room_id = e.room_id WHERE e.room_id = ? AND e.student_id = ? AND r.institution_id = ? LIMIT 1');
            $enr->execute([$challenge['room_id'], $user['user_id'], (int)($user['institution_id'] ?? 0)]);
            if (!$enr->fetch()) {
                json_error('You must join this room to view its challenges', 403);
            }

            // Section-targeted challenge: block if student's section doesn't match
            $targetSection = $challenge['target_section'] ?? 'ALL';
            if ($targetSection !== 'ALL' && ($user['section'] ?? '') !== $targetSection) {
                json_error('This challenge is not assigned to your section.', 403);
            }

            // Scheduled unlock: return locked status if starts_at is in the future
            $startsAt = $challenge['starts_at'] ?? null;
            if ($startsAt !== null && strtotime($startsAt) > time()) {
                json_response([
                    'challenge'  => array_merge($challenge, ['rubrics' => decode_challenge_rubrics($challenge['rubrics_json'] ?? null)]),
                    'locked'     => true,
                    'unlocks_at' => $startsAt,
                    'submission' => null,
                    'test_cases' => [],
                ]);
                return true;
            }

            // Find existing submission
            $subStmt = $pdo->prepare('SELECT submission_id, code, status, final_score, rubric_scores_json FROM submissions WHERE challenge_id = ? AND student_id = ? LIMIT 1');
            $subStmt->execute([$challengeId, $user['user_id']]);
            $submission = $subStmt->fetch();

            if (!$submission) {
                // Opening challenge creates in_progress submission with starter code
                $starter = (string)($challenge['starter_code'] ?? '');
                $createSub = $pdo->prepare('
                    INSERT INTO submissions (challenge_id, student_id, code, status)
                    VALUES (?, ?, ?, "in_progress")
                ');
                $createSub->execute([$challengeId, $user['user_id'], $starter]);
                $subId = (int)$pdo->lastInsertId();
                $submission = [
                    'submission_id'      => $subId,
                    'code'               => $starter,
                    'status'             => 'in_progress',
                    'final_score'        => null,
                    'rubric_scores_json' => null,
                ];
            }

            // Student test cases: mask input/expected_output when is_hidden == 1
            $tcStmt = $pdo->prepare('SELECT test_case_id, input, expected_output, is_hidden FROM test_cases WHERE challenge_id = ? ORDER BY test_case_id ASC');
            $tcStmt->execute([$challengeId]);
            $rawTCs = $tcStmt->fetchAll();

            $studentTCs = [];
            $hiddenIdx = 1;
            foreach ($rawTCs as $tc) {
                $isHidden = (int)($tc['is_hidden'] ?? 0) === 1;
                $studentTCs[] = [
                    'test_case_id'    => (int)$tc['test_case_id'],
                    'is_hidden'       => $isHidden ? 1 : 0,
                    'label'           => $isHidden ? "Hidden Test Case #{$hiddenIdx}" : "Sample Case",
                    'input'           => $isHidden ? '[Hidden Test Case]' : $tc['input'],
                    'expected_output' => $isHidden ? '[Hidden Test Case]' : $tc['expected_output'],
                ];
                if ($isHidden) {
                    $hiddenIdx++;
                }
            }

            json_response([
                'challenge'  => $challenge,
                'submission' => $submission,
                'test_cases' => $studentTCs,
            ]);            return true;
        }

        // Professor flow: return challenge with test cases
        if (empty($user['is_admin']) && ((int)$challenge['created_by'] !== (int)$user['user_id'] || (int)$challenge['institution_id'] !== (int)($user['institution_id'] ?? 0))) {
            json_error('Forbidden. You do not manage this challenge.', 403);
        }

        $tcStmt = $pdo->prepare('SELECT test_case_id, input, expected_output, is_hidden FROM test_cases WHERE challenge_id = ? ORDER BY test_case_id ASC');
        $tcStmt->execute([$challengeId]);
        $testCases = array_map(function ($tc) {
            $tc['is_hidden'] = (int)($tc['is_hidden'] ?? 0);
            return $tc;
        }, $tcStmt->fetchAll());

        json_response([
            'challenge'  => $challenge,
            'test_cases' => $testCases,
        ]);
        return true;
    }

    return false;
}
