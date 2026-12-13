<?php
declare(strict_types=1);

require_once __DIR__ . '/db.php';
require_once __DIR__ . '/response.php';
require_once __DIR__ . '/auth.php';
require_once __DIR__ . '/rubrics.php';

/** Only the professor who owns a classroom manages it. Admins never manage classroom content. */
function is_room_manager(array $user, array $room): bool
{
    return $user['role'] === 'professor' && (int)$room['professor_id'] === (int)$user['user_id'];
}

/** True when the student has an active (approved) enrollment in the classroom. */
function is_active_member(PDO $pdo, int $roomId, int $studentId): bool
{
    $st = $pdo->prepare("SELECT 1 FROM enrollments WHERE room_id = ? AND student_id = ? AND status = 'active'");
    $st->execute([$roomId, $studentId]);
    return (bool)$st->fetchColumn();
}

/**
 * Loads a challenge and enforces every access rule in one place, so reading, running and
 * submitting can never disagree. $challenge['locked'] is true before its start time.
 */
function challenge_for_user(PDO $pdo, array $user, int $challengeId): array
{
    $stmt = $pdo->prepare('
        SELECT c.*, r.professor_id, r.is_archived, r.name AS room_name
        FROM challenges c JOIN rooms r ON r.room_id = c.room_id
        WHERE c.challenge_id = ?
    ');
    $stmt->execute([$challengeId]);
    $c = $stmt->fetch();
    if (!$c) {
        json_error('Challenge not found', 404);
    }
    $c['locked'] = false;

    if ($user['role'] === 'professor') {
        if (!is_room_manager($user, $c)) {
            json_error('Forbidden. You do not manage this challenge.', 403);
        }
    } elseif ($user['role'] === 'student') {
        if (!is_active_member($pdo, (int)$c['room_id'], (int)$user['user_id'])) {
            json_error('Your enrollment in this class must be approved before you can open its challenges.', 403);
        }
        $c['locked'] = $c['starts_at'] !== null && strtotime($c['starts_at']) > time();
    } else {
        json_error('Forbidden. Administrators do not access classroom content.', 403);
    }
    $c['rubrics'] = rubric_decode($c['rubrics_json']);
    unset($c['rubrics_json']);
    return $c;
}

function require_unlocked(array $challenge): void
{
    if ($challenge['locked']) {
        json_error('This challenge has not opened yet.', 403);
    }
}

/** One code run per user at a time; the session is released so autosave and polling keep working. */
function begin_code_run(array $user): mixed
{
    session_write_close();
    $fh = fopen(sys_get_temp_dir() . '/coderoom_run_user_' . (int)$user['user_id'] . '.lock', 'c');
    if (!$fh || !flock($fh, LOCK_EX | LOCK_NB)) {
        json_error('Your previous run is still going. Wait for it to finish.', 409);
    }
    return $fh;
}

/** Runs code against sample and custom cases and shapes the response for the editor's Tests panel. */
function run_code_cases(string $language, string $code, array $cases): array
{
    $grade = grade_submission($language, $code, $cases);
    if ($grade['status'] !== 'graded') {
        return ['status' => $grade['status'], 'message' => $grade['error_message'], 'results' => [], 'passed' => 0, 'total' => 0, 'warning' => null];
    }
    $results = [];
    $passed = $total = 0;
    foreach ($grade['results'] as $i => $r) {
        $case = $cases[$i];
        $checked = $case['expected_output'] !== null;
        // Without an expected output a clean run is just "finished", never right or wrong.
        $status = !$checked && in_array($r['status'], ['passed', 'wrong_answer'], true) ? 'finished' : $r['status'];
        if ($checked) {
            $total++;
            $passed += $r['passed'] ? 1 : 0;
        }
        $results[] = [
            'kind'            => $case['kind'],
            'label'           => $case['label'],
            'status'          => $status,
            'input'           => $case['input'],
            'expected_output' => $case['expected_output'],
            'actual_output'   => $r['actual_output'],
            'stderr'          => str_replace('/work/', '', $r['stderr']),
            'verdict'         => $status === 'finished' ? 'Finished' : $r['verdict'],
            'exit_code'       => $r['exit_code'],
            'time_ms'         => $r['time_ms'],
        ];
    }
    return ['status' => 'ok', 'message' => null, 'results' => $results, 'passed' => $passed, 'total' => $total, 'warning' => $grade['hardcode_warning']];
}

function custom_cases_from(mixed $raw, int $limit): array
{
    $cases = [];
    foreach (is_array($raw) ? array_slice(array_values($raw), 0, $limit) : [] as $i => $c) {
        $expected = isset($c['expected_output']) ? (string)$c['expected_output'] : '';
        $cases[] = [
            'kind'            => 'custom',
            'label'           => 'Case ' . ($i + 1),
            'input'           => substr((string)($c['input'] ?? ''), 0, 65536),
            'expected_output' => trim($expected) === '' ? null : $expected,
        ];
    }
    return $cases;
}
