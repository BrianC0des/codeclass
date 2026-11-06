<?php
declare(strict_types=1);

require_once __DIR__ . '/../db.php';
require_once __DIR__ . '/../response.php';
require_once __DIR__ . '/../auth.php';

function handle_challenge_routes(string $method, string $path): bool
{
    $pdo = db();

    // POST /api/challenges (create challenge + test cases)
    if ($method === 'POST' && $path === '/api/challenges') {
        $user = require_role('professor');
        $body = read_json();

        $roomId = (int)($body['room_id'] ?? 0);
        $title = trim($body['title'] ?? '');
        $description = trim($body['description'] ?? '');
        $language = trim($body['language'] ?? '');
        $deadline = trim($body['deadline'] ?? '');
        $testCases = $body['test_cases'] ?? [];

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
        $roomStmt = $pdo->prepare('SELECT room_id FROM rooms WHERE room_id = ? AND created_by = ? LIMIT 1');
        $roomStmt->execute([$roomId, $user['user_id']]);
        if (!$roomStmt->fetch() && empty($user['is_admin'])) {
            json_error('Forbidden. You do not own this room.', 403);
        }

        // Validate deadline format
        $ts = strtotime($deadline);
        if ($ts === false) {
            json_error('Invalid deadline datetime format');
        }
        $formattedDeadline = date('Y-m-d H:i:s', $ts);

        $pdo->beginTransaction();
        try {
            $chalStmt = $pdo->prepare('
                INSERT INTO challenges (room_id, title, description, language, deadline)
                VALUES (?, ?, ?, ?, ?)
            ');
            $chalStmt->execute([$roomId, $title, $description, $language, $formattedDeadline]);
            $challengeId = (int)$pdo->lastInsertId();

            $tcStmt = $pdo->prepare('
                INSERT INTO test_cases (challenge_id, input, expected_output)
                VALUES (?, ?, ?)
            ');
            foreach ($testCases as $tc) {
                $input = (string)($tc['input'] ?? '');
                $expected = (string)($tc['expected_output'] ?? '');
                $tcStmt->execute([$challengeId, $input, $expected]);
            }

            $pdo->commit();
            json_response([
                'challenge' => [
                    'challenge_id' => $challengeId,
                    'room_id'      => $roomId,
                    'title'        => $title,
                    'language'     => $language,
                    'deadline'     => $formattedDeadline,
                ]
            ], 201);
            return true;
        } catch (Throwable $e) {
            $pdo->rollBack();
            json_error('Failed to create challenge: ' . $e->getMessage(), 500);
        }
    }

    // GET /api/challenges/:id
    if ($method === 'GET' && preg_match('#^/api/challenges/(\d+)$#', $path, $m)) {
        $user = require_auth();
        $challengeId = (int)$m[1];

        $stmt = $pdo->prepare('
            SELECT c.challenge_id, c.room_id, c.title, c.description, c.language, c.deadline,
                   r.created_by, r.name AS room_name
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

        // Student flow: verify enrollment and get/create in_progress submission
        if ($user['role'] === 'student') {
            $enr = $pdo->prepare('SELECT enrollment_id FROM enrollments WHERE room_id = ? AND student_id = ? LIMIT 1');
            $enr->execute([$challenge['room_id'], $user['user_id']]);
            if (!$enr->fetch()) {
                json_error('You must join this room to view its challenges', 403);
            }

            // Find existing submission
            $subStmt = $pdo->prepare('SELECT submission_id, code, status, final_score FROM submissions WHERE challenge_id = ? AND student_id = ? LIMIT 1');
            $subStmt->execute([$challengeId, $user['user_id']]);
            $submission = $subStmt->fetch();

            if (!$submission) {
                // Opening challenge creates in_progress submission with starter code
                $createSub = $pdo->prepare('
                    INSERT INTO submissions (challenge_id, student_id, code, status)
                    VALUES (?, ?, "", "in_progress")
                ');
                $createSub->execute([$challengeId, $user['user_id']]);
                $subId = (int)$pdo->lastInsertId();
                $submission = [
                    'submission_id' => $subId,
                    'code'          => '',
                    'status'        => 'in_progress',
                    'final_score'   => null,
                ];
            }

            json_response([
                'challenge'  => $challenge,
                'submission' => $submission,
            ]);
            return true;
        }

        // Professor flow: return challenge with test cases
        if ((int)$challenge['created_by'] !== (int)$user['user_id'] && empty($user['is_admin'])) {
            json_error('Forbidden. You do not manage this challenge.', 403);
        }

        $tcStmt = $pdo->prepare('SELECT test_case_id, input, expected_output FROM test_cases WHERE challenge_id = ? ORDER BY test_case_id ASC');
        $tcStmt->execute([$challengeId]);
        $testCases = $tcStmt->fetchAll();

        json_response([
            'challenge'  => $challenge,
            'test_cases' => $testCases,
        ]);
        return true;
    }

    return false;
}
