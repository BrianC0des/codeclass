<?php
declare(strict_types=1);

require_once __DIR__ . '/../db.php';
require_once __DIR__ . '/../response.php';
require_once __DIR__ . '/../auth.php';
require_once __DIR__ . '/../grader.php';
require_once __DIR__ . '/../rubrics.php';
require_once __DIR__ . '/../terminal.php';
require_once __DIR__ . '/../challenge_access.php';

/** Validates and cleans test cases. An empty input is fine; a missing expected output is not. */
function test_cases_from(mixed $raw): array
{
    if (!is_array($raw) || count($raw) === 0) {
        json_error('Add at least one test case.');
    }
    if (count($raw) > 50) {
        json_error('A challenge can have at most 50 test cases.');
    }
    $cases = [];
    foreach (array_values($raw) as $i => $tc) {
        $expected = (string)($tc['expected_output'] ?? '');
        if (trim($expected) === '') {
            json_error('Test case ' . ($i + 1) . ' needs an expected output.');
        }
        $cases[] = [
            'test_case_id'    => (int)($tc['test_case_id'] ?? 0),
            'input'           => (string)($tc['input'] ?? ''),
            'expected_output' => $expected,
            'is_hidden'       => !empty($tc['is_hidden']) ? 1 : 0,
        ];
    }
    return $cases;
}

function schedule_from(string $deadline, string $startsAt): array
{
    $end = strtotime($deadline);
    if ($deadline === '' || $end === false) {
        json_error('Choose a valid deadline.');
    }
    $start = $startsAt !== '' ? strtotime($startsAt) : null;
    if ($start === false) {
        json_error('The opening time is not valid.');
    }
    if ($start !== null && $start >= $end) {
        json_error('The opening time must be before the deadline.');
    }
    return [date('Y-m-d H:i:s', $end), $start !== null ? date('Y-m-d H:i:s', $start) : null];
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

        $testCases = test_cases_from($testCases);

        // Verify room ownership
        $roomStmt = $pdo->prepare('SELECT professor_id, is_archived FROM rooms WHERE room_id = ? LIMIT 1');
        $roomStmt->execute([$roomId]);
        $room = $roomStmt->fetch();
        if (!$room || !is_room_manager($user, $room)) {
            json_error('Forbidden. You do not own this room.', 403);
        }
        if ((int)$room['is_archived'] === 1) {
            json_error('This class is archived. Unarchive it to add challenges.', 409);
        }
        if (mb_strlen($title) > 160) {
            json_error('Title must be at most 160 characters');
        }

        [$formattedDeadline, $formattedStartsAt] = schedule_from($deadline, (string)$startsAt);
        [$rubrics, $rubricError] = rubric_from_input($body['rubrics'] ?? $body['rubric'] ?? null);
        if ($rubricError !== null) {
            json_error($rubricError);
        }
        $rubricsJson = json_encode($rubrics, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);

        $pdo->beginTransaction();
        try {
            $chalStmt = $pdo->prepare('
                INSERT INTO challenges (room_id, title, description, language, difficulty, starter_code, deadline, rubrics_json, starts_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ');
            $chalStmt->execute([$roomId, $title, $description, $language, $difficulty, $starterCode, $formattedDeadline, $rubricsJson, $formattedStartsAt]);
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
                    'starts_at'      => $formattedStartsAt,
                    'rubrics'        => rubric_decode($rubricsJson),
                ]
            ], 201);
            return true;
        } catch (Throwable $e) {
            $pdo->rollBack();
            error_log((string)$e);
            json_error('The challenge could not be created. Check the fields and try again.', 500);
        }
    }

    // PUT /api/challenges/:id (update challenge + test cases + rubrics)
    if ($method === 'PUT' && preg_match('#^/api/challenges/(\d+)$#', $path, $m)) {
        $user = require_role('professor');
        $challengeId = (int)$m[1];
        $body = read_json();

        $stmt = $pdo->prepare('
            SELECT c.*, r.professor_id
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

        if (!is_room_manager($user, $challenge)) {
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
        if (!in_array($difficulty, ['Easy', 'Medium', 'Hard'], true)) {
            $difficulty = 'Medium';
        }

        if ($title === '' || $description === '') {
            json_error('Title and problem statement are required.');
        }
        [$deadline, $startsAt] = schedule_from(
            trim((string)($body['deadline'] ?? $challenge['deadline'])),
            trim((string)(array_key_exists('starts_at', $body) ? $body['starts_at'] : $challenge['starts_at']))
        );
        if ($title === '' || mb_strlen($title) > 160) {
            json_error('Title is required (up to 160 characters)');
        }
        if ($language !== $challenge['language']) {
            $done = $pdo->prepare('SELECT COUNT(*) FROM submissions WHERE challenge_id = ? AND status <> "in_progress"');
            $done->execute([$challengeId]);
            if ((int)$done->fetchColumn() > 0) {
                json_error('Students have already submitted, so the language is locked.', 409);
            }
        }
        $rubricsJson = $challenge['rubrics_json'];
        if (isset($body['rubrics'])) {
            [$rubrics, $rubricError] = rubric_from_input($body['rubrics']);
            if ($rubricError !== null) {
                json_error($rubricError);
            }
            $rubricsJson = json_encode($rubrics, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
            $shape = static fn (array $r) => array_map(static fn ($c) => [$c['id'], $c['max_points'], $c['is_auto']], $r);
            if ($shape($rubrics) !== $shape(rubric_decode($challenge['rubrics_json']))) {
                $done = $pdo->prepare('SELECT COUNT(*) FROM submissions WHERE challenge_id = ? AND status <> "in_progress"');
                $done->execute([$challengeId]);
                if ((int)$done->fetchColumn() > 0) {
                    json_error('Students have already submitted, so the criteria and points are locked. You can still edit the wording.', 409);
                }
            }
        }
        $testCases = null;
        if (array_key_exists('test_cases', $body)) {
            $submitted = $pdo->prepare('SELECT COUNT(*) FROM submissions WHERE challenge_id = ? AND status <> "in_progress"');
            $submitted->execute([$challengeId]);
            if ((int)$submitted->fetchColumn() > 0) {
                json_error('Test cases are locked after students submit so existing grading results remain accurate. Create a new challenge to change the test cases.', 409);
            }
            $testCases = test_cases_from($body['test_cases']);
        }

        $pdo->beginTransaction();
        try {
            $upd = $pdo->prepare('
                UPDATE challenges
                SET title = ?, description = ?, language = ?, difficulty = ?, starter_code = ?, deadline = ?, rubrics_json = ?, starts_at = ?
                WHERE challenge_id = ?
            ');
            $upd->execute([$title, $description, $language, $difficulty, $starterCode, $deadline, $rubricsJson, $startsAt, $challengeId]);

            if ($testCases !== null) {
                // Keep existing rows: deleting a test case also deletes students' recorded results for it.
                $ids = $pdo->prepare('SELECT test_case_id FROM test_cases WHERE challenge_id = ?');
                $ids->execute([$challengeId]);
                $existing = array_map('intval', $ids->fetchAll(PDO::FETCH_COLUMN));
                $updTc = $pdo->prepare('UPDATE test_cases SET input = ?, expected_output = ?, is_hidden = ? WHERE test_case_id = ?');
                $insTc = $pdo->prepare('INSERT INTO test_cases (input, expected_output, is_hidden, challenge_id) VALUES (?, ?, ?, ?)');
                $kept = [];
                foreach ($testCases as $tc) {
                    $values = [$tc['input'], $tc['expected_output'], $tc['is_hidden']];
                    if (in_array($tc['test_case_id'], $existing, true)) {
                        $updTc->execute([...$values, $tc['test_case_id']]);
                        $kept[] = $tc['test_case_id'];
                    } else {
                        $insTc->execute([...$values, $challengeId]);
                    }
                }
                $delTc = $pdo->prepare('DELETE FROM test_cases WHERE test_case_id = ?');
                foreach (array_diff($existing, $kept) as $gone) {
                    $delTc->execute([$gone]);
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
                    'rubrics'      => rubric_decode($rubricsJson),
                ]
            ]);
            return true;
        } catch (Throwable $e) {
            $pdo->rollBack();
            error_log((string)$e);
            json_error('The challenge could not be updated. Check the fields and try again.', 500);
        }
    }

    // DELETE /api/challenges/:id (professor deletes an owned challenge and its dependent records)
    if ($method === 'DELETE' && preg_match('#^/api/challenges/(\\d+)$#', $path, $m)) {
        $user = require_role('professor');
        $challengeId = (int)$m[1];

        $stmt = $pdo->prepare('
            SELECT c.challenge_id, c.title, r.professor_id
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
        if (!is_room_manager($user, $challenge)) {
            json_error('Forbidden. You do not manage this challenge.', 403);
        }

        $submitted = $pdo->prepare('SELECT COUNT(*) FROM submissions WHERE challenge_id = ?');
        $submitted->execute([$challengeId]);
        if ((int)$submitted->fetchColumn() > 0) {
            json_error('This challenge has student submissions and cannot be deleted. Archive the classroom to preserve its academic records.', 409);
        }

        // Only test cases go with it; anything with submissions was refused above (and by the FK).
        $delete = $pdo->prepare('DELETE FROM challenges WHERE challenge_id = ?');
        $delete->execute([$challengeId]);
        json_response(['success' => true, 'deleted_challenge_id' => $challengeId]);
        return true;
    }

    // POST /api/challenges/:id/run { code, custom_cases: [{ input, expected_output? }] }
    // Checks the sample cases plus the student's own. Nothing is recorded.
    if ($method === 'POST' && preg_match('#^/api/challenges/(\d+)/run$#', $path, $m)) {
        $user = require_auth();
        $body = read_json();
        $challenge = challenge_for_user($pdo, $user, (int)$m[1]);
        require_unlocked($challenge);

        $tc = $pdo->prepare('SELECT input, expected_output FROM test_cases WHERE challenge_id = ? AND is_hidden = 0 ORDER BY test_case_id');
        $tc->execute([(int)$m[1]]);
        $cases = [];
        foreach ($tc->fetchAll() as $i => $row) {
            $cases[] = ['kind' => 'sample', 'label' => 'Sample ' . ($i + 1), 'input' => $row['input'], 'expected_output' => $row['expected_output']];
        }
        $cases = array_merge($cases, custom_cases_from($body['custom_cases'] ?? [], 10));
        if ($cases === []) {
            json_error('This challenge has no sample cases. Add your own case or use the terminal.');
        }
        $lock = begin_code_run($user);
        $result = run_code_cases($challenge['language'], (string)($body['code'] ?? ''), $cases);
        fclose($lock);
        json_response($result);
    }

    // POST /api/code/run { language, code, cases } (professor checks a reference solution)
    if ($method === 'POST' && $path === '/api/code/run') {
        $user = require_role('professor');
        $body = read_json();
        $cases = custom_cases_from($body['cases'] ?? [], 50);
        if ($cases === []) {
            json_error('Add at least one test case first.');
        }
        $lock = begin_code_run($user);
        $result = run_code_cases((string)($body['language'] ?? ''), (string)($body['code'] ?? ''), $cases);
        fclose($lock);
        json_response($result);
    }

    // POST /api/challenges/:id/terminal { code } (start an interactive run)
    if ($method === 'POST' && preg_match('#^/api/challenges/(\d+)/terminal$#', $path, $m)) {
        $user = require_auth();
        $body = read_json();
        $challenge = challenge_for_user($pdo, $user, (int)$m[1]);
        require_unlocked($challenge);
        session_write_close();
        [$id, $error] = terminal_start((int)$user['user_id'], $challenge['language'], (string)($body['code'] ?? ''));
        if ($error !== null) {
            json_error($error);
        }
        json_response(['session_id' => $id], 201);
    }

    // GET | POST | DELETE /api/terminal/:id (poll output, send input, stop)
    if (preg_match('#^/api/terminal/([a-f0-9]{32})$#', $path, $m)) {
        $user = require_auth();
        session_write_close();
        $dir = terminal_dir($m[1], (int)$user['user_id']);
        if ($dir === null) {
            json_error('This run has ended.', 404);
        }
        if ($method === 'DELETE') {
            touch($dir . '/stop');
            json_response(['success' => true]);
        }
        if ($method === 'POST') {
            $body = read_json();
            if (!empty($body['eof'])) {
                touch($dir . '/eof');
            } else {
                $text = (string)($body['text'] ?? '');
                clearstatcache();
                if ((int)filesize($dir . '/input') + strlen($text) > TERMINAL_MAX_INPUT) {
                    json_error('Too much input for one run.');
                }
                file_put_contents($dir . '/input', $text, FILE_APPEND | LOCK_EX);
            }
            json_response(['success' => true]);
        }
        // State is read before output so a finished state always comes with the complete output.
        $state = terminal_state($dir);
        $offset = max(0, (int)($_GET['offset'] ?? 0));
        $chunk = (string)file_get_contents($dir . '/output', false, null, $offset, 65536);
        // Never split a multi-byte character across two polls.
        $text = mb_strcut($chunk, 0, strlen($chunk), 'UTF-8');
        if (strlen($chunk) < 65536 && !in_array($state['status'], ['starting', 'running'], true)) {
            $text = $chunk;
        }
        json_response($state + ['output' => mb_scrub($text, 'UTF-8'), 'offset' => $offset + strlen($text)]);
    }

    // GET /api/challenges/:id
    if ($method === 'GET' && preg_match('#^/api/challenges/(\d+)$#', $path, $m)) {
        $user = require_auth();
        $challengeId = (int)$m[1];
        $challenge = challenge_for_user($pdo, $user, $challengeId);

        $tc = $pdo->prepare('SELECT test_case_id, input, expected_output, is_hidden FROM test_cases WHERE challenge_id = ? ORDER BY test_case_id');
        $tc->execute([$challengeId]);
        $testCases = $tc->fetchAll();

        if ($user['role'] !== 'student') {
            $subs = $pdo->prepare('SELECT COUNT(*) FROM submissions WHERE challenge_id = ? AND status <> "in_progress"');
            $subs->execute([$challengeId]);
            json_response(['challenge' => $challenge, 'test_cases' => $testCases, 'submission_count' => (int)$subs->fetchColumn()]);
        }

        if ($challenge['locked']) {
            $public = array_intersect_key($challenge, array_flip(['challenge_id', 'room_id', 'room_name', 'title', 'language', 'deadline', 'starts_at', 'locked']));
            json_response(['challenge' => $public, 'submission' => null, 'test_cases' => [], 'hidden_count' => 0]);
        }

        // Opening a challenge starts the attempt. INSERT IGNORE: two tabs may open it at once.
        $pdo->prepare('INSERT IGNORE INTO submissions (challenge_id, student_id, code, status) VALUES (?, ?, ?, "in_progress")')
            ->execute([$challengeId, $user['user_id'], (string)($challenge['starter_code'] ?? '')]);
        $sub = $pdo->prepare('SELECT submission_id, code, status, final_score, submitted_at FROM submissions WHERE challenge_id = ? AND student_id = ?');
        $sub->execute([$challengeId, $user['user_id']]);

        $visible = array_values(array_filter($testCases, static fn ($t) => !(int)$t['is_hidden']));
        json_response([
            'challenge'    => $challenge,
            'submission'   => $sub->fetch(),
            'test_cases'   => $visible,
            'hidden_count' => count($testCases) - count($visible),
            'server_time'  => date('Y-m-d H:i:s'),
        ]);
    }

    return false;
}
