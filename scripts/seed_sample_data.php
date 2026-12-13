<?php
declare(strict_types=1);

/**
 * Development sample data (schema version 13). Uses well-known demo passwords: never run it on a
 * production or classroom database.
 */

require_once __DIR__ . '/../src/db.php';
require_once __DIR__ . '/../src/grader.php';
require_once __DIR__ . '/../src/academic.php';
require_once __DIR__ . '/../src/rubrics.php';

$pdo = get_db();

echo "Seeding CodeRoom database with sample data...\n";

// 1. Programs and the current academic term
$programs = ['BSCS' => 'BS Computer Science', 'BSIT' => 'BS Information Technology', 'ACT-AD' => 'Associate in Computer Technology (Application Development)'];
$insProgram = $pdo->prepare('INSERT IGNORE INTO programs (code, name) VALUES (?, ?)');
foreach ($programs as $code => $name) {
    $insProgram->execute([$code, $name]);
}
$pdo->exec("INSERT IGNORE INTO academic_terms (school_year, semester) VALUES ('2026-2027', '1st Semester')");
if (current_term($pdo) === null) {
    $pdo->exec("UPDATE academic_terms SET is_current = 1 WHERE school_year = '2026-2027' AND semester = '1st Semester' AND status = 'open'");
}
$termId = (int)(current_term($pdo)['term_id'] ?? 0);
/** Section id for "BSCS 2B"-style text, created on first use. */
$sectionFor = static function (string $programCode, string $label) use ($pdo): int {
    $name = trim((string)preg_replace('/^' . preg_quote($programCode, '/') . '\s*/i', '', $label));
    $year = preg_match('/([1-5])/', $name, $m) ? (int)$m[1] : 1;
    $pid = (int)$pdo->query('SELECT program_id FROM programs WHERE code = ' . $pdo->quote($programCode))->fetchColumn();
    $pdo->prepare('INSERT IGNORE INTO sections (program_id, year_level, name) VALUES (?, ?, ?)')->execute([$pid, $year, $name]);
    $st = $pdo->prepare('SELECT section_id FROM sections WHERE program_id = ? AND year_level = ? AND name = ?');
    $st->execute([$pid, $year, $name]);
    return (int)$st->fetchColumn();
};
echo "✓ Programs, sections and the current term (SY 2026-2027 · 1st Semester)\n";

// 2. Users
$users = [
    [
        'first_name'     => 'System',
        'middle_name'    => null,
        'last_name'      => 'Administrator',
        'email'          => 'admin@wmsu.edu.ph',
        'password'       => 'admin123',
        'role'           => 'admin',
        'student_number' => null,
        'program'        => 'BSCS',
        'year_level'     => null,
        'section'        => null,
    ],
    [
        'first_name'     => 'Alan',
        'middle_name'    => 'M.',
        'last_name'      => 'Turing',
        'email'          => 'prof@wmsu.edu.ph',
        'password'       => 'prof123',
        'role'           => 'professor',
        'student_number' => null,
        'program'        => 'BSCS',
        'year_level'     => null,
        'section'        => null,
    ],
    [
        'first_name'     => 'John',
        'middle_name'    => 'D.',
        'last_name'      => 'Doe',
        'email'          => 'student1@wmsu.edu.ph',
        'password'       => 'password123',
        'role'           => 'student',
        'student_number' => '2023-01001',
        'program'        => 'BSCS',
        'year_level'     => '2nd Year',
        'section'        => 'BSCS 2B',
    ],
    [
        'first_name'     => 'Jane',
        'middle_name'    => 'A.',
        'last_name'      => 'Smith',
        'email'          => 'student2@wmsu.edu.ph',
        'password'       => 'password123',
        'role'           => 'student',
        'student_number' => '2023-01002',
        'program'        => 'BSIT',
        'year_level'     => '2nd Year',
        'section'        => 'BSIT 2A',
    ],
    [
        'first_name'     => 'Carlos',
        'middle_name'    => 'B.',
        'last_name'      => 'Santos',
        'email'          => 'student3@wmsu.edu.ph',
        'password'       => 'password123',
        'role'           => 'student',
        'student_number' => '2023-01003',
        'program'        => 'ACT-AD',
        'year_level'     => '2nd Year',
        'section'        => 'ACT-AD 2A',
    ],
];

$userMap = []; // email => user_id
$ins = $pdo->prepare('INSERT INTO users (first_name, middle_name, last_name, email, password_hash, role, student_number, is_verified) VALUES (?, ?, ?, ?, ?, ?, ?, 1)');
foreach ($users as $u) {
    $check = $pdo->prepare('SELECT user_id FROM users WHERE email = ?');
    $check->execute([$u['email']]);
    $existing = $check->fetchColumn();
    if ($existing) {
        // Existing accounts keep their role (the database refuses role changes for accounts with history).
        $pdo->prepare('UPDATE users SET first_name = ?, middle_name = ?, last_name = ?, password_hash = ?, is_verified = 1 WHERE user_id = ?')
            ->execute([$u['first_name'], $u['middle_name'], $u['last_name'], password_hash($u['password'], PASSWORD_DEFAULT), $existing]);
        $userMap[$u['email']] = (int)$existing;
    } else {
        $ins->execute([$u['first_name'], $u['middle_name'], $u['last_name'], $u['email'], password_hash($u['password'], PASSWORD_DEFAULT),
            $u['role'], $u['role'] === 'student' ? $u['student_number'] : null]);
        $userMap[$u['email']] = (int)$pdo->lastInsertId();
    }
    if ($u['role'] === 'student' && !empty($u['section']) && $termId > 0) {
        set_student_section($pdo, $userMap[$u['email']], $sectionFor($u['program'], $u['section']));
    }
}
echo "✓ Users seeded (Admin, Professor, and 3 Students with BSCS, BSIT, ACT-AD sections)\n";

$profId = $userMap['prof@wmsu.edu.ph'];

// 3. Classrooms, each targeting one section offering in the current term
$rooms = [
    ['name' => 'CS 211 - Data Structures & Algorithms', 'subject_code' => 'CS 211', 'program' => 'BSCS', 'section' => 'BSCS 2B', 'join_code' => 'CS211A'],
    ['name' => 'CC 102 - Computer Programming 2 (OOP)', 'subject_code' => 'CC 102', 'program' => 'BSIT', 'section' => 'BSIT 1A', 'join_code' => 'CC102B'],
];
$roomMap = []; // join_code => room_id
foreach ($rooms as $r) {
    $check = $pdo->prepare('SELECT room_id FROM rooms WHERE join_code = ?');
    $check->execute([$r['join_code']]);
    $id = $check->fetchColumn();
    if (!$id) {
        $offering = ensure_offering($pdo, $sectionFor($r['program'], $r['section']), $termId);
        $pdo->prepare('INSERT INTO rooms (professor_id, offering_id, name, subject_code, join_code) VALUES (?, ?, ?, ?, ?)')
            ->execute([$profId, $offering, $r['name'], $r['subject_code'], $r['join_code']]);
        $id = $pdo->lastInsertId();
    }
    $roomMap[$r['join_code']] = (int)$id;
}
echo "✓ Classrooms created: CS 211 (join code: CS211A) and CC 102 (join code: CC102B)\n";

// 4. Enrollments (approved)
$enrollStmt = $pdo->prepare("INSERT IGNORE INTO enrollments (room_id, student_id, status, decided_at) VALUES (?, ?, 'active', NOW())");
foreach (['student1@wmsu.edu.ph', 'student2@wmsu.edu.ph', 'student3@wmsu.edu.ph'] as $email) {
    $enrollStmt->execute([$roomMap['CS211A'], $userMap[$email]]);
}
$enrollStmt->execute([$roomMap['CC102B'], $userMap['student1@wmsu.edu.ph']]);
echo "✓ Students enrolled in courses\n";

// 5. Challenges
$rubricsJson = json_encode(DEFAULT_CHALLENGE_RUBRIC, JSON_UNESCAPED_SLASHES);

$challenges = [
    [
        'room_id'      => $roomMap['CS211A'],
        'title'        => 'Two Sum Problem',
        'description'  => "Given an array of integers `nums` and an integer `target`, return indices of the two numbers such that they add up to `target`.\n\nInput format:\nLine 1: space-separated integers\nLine 2: target integer\n\nOutput format:\nIndices of the two numbers separated by a space (in ascending order).",
        'language'     => 'Python',
        'difficulty'   => 'Easy',
        'starter_code' => "import sys\n\n# Read input and solve\nlines = sys.stdin.read().strip().split('\\n')\n",
        'deadline'     => date('Y-m-d 23:59:59', strtotime('+7 days')),
        'test_cases'   => [
            ['input' => "2 7 11 15\n9", 'expected_output' => "0 1", 'is_hidden' => 0],
            ['input' => "3 2 4\n6", 'expected_output' => "1 2", 'is_hidden' => 0],
            ['input' => "3 3\n6", 'expected_output' => "0 1", 'is_hidden' => 1],
            ['input' => "1 5 8 12\n13", 'expected_output' => "1 2", 'is_hidden' => 1],
        ],
    ],
    [
        'room_id'      => $roomMap['CS211A'],
        'title'        => 'Array Reversal in Place',
        'description'  => "Write a program that takes an integer N followed by N space-separated numbers, and outputs the numbers in reverse order.\n\nInput format:\nLine 1: N\nLine 2: space-separated integers\n\nOutput:\nReversed array elements separated by a space.",
        'language'     => 'C++',
        'difficulty'   => 'Medium',
        'starter_code' => "#include <iostream>\n#include <vector>\nusing namespace std;\n\nint main() {\n    int n;\n    if (cin >> n) {\n        // your code here\n    }\n    return 0;\n}\n",
        'deadline'     => date('Y-m-d 23:59:59', strtotime('+10 days')),
        'test_cases'   => [
            ['input' => "5\n1 2 3 4 5", 'expected_output' => "5 4 3 2 1", 'is_hidden' => 0],
            ['input' => "3\n10 20 30", 'expected_output' => "30 20 10", 'is_hidden' => 0],
            ['input' => "1\n42", 'expected_output' => "42", 'is_hidden' => 1],
            ['input' => "4\n-1 -2 -3 -4", 'expected_output' => "-4 -3 -2 -1", 'is_hidden' => 1],
        ],
    ],
    [
        'room_id'      => $roomMap['CC102B'],
        'title'        => 'Palindrome Checker',
        'description'  => "Given a string or number input, determine if it reads the same backward as forward. Output `true` or `false`.\n\nInput format:\nA single token/number.\n\nOutput:\n`true` or `false`.",
        'language'     => 'Java',
        'difficulty'   => 'Easy',
        'starter_code' => "import java.util.Scanner;\n\npublic class Main {\n    public static void main(String[] args) {\n        Scanner sc = new Scanner(System.in);\n        // your code here\n    }\n}\n",
        'deadline'     => date('Y-m-d 23:59:59', strtotime('+14 days')),
        'test_cases'   => [
            ['input' => "121", 'expected_output' => "true", 'is_hidden' => 0],
            ['input' => "-121", 'expected_output' => "false", 'is_hidden' => 0],
            ['input' => "racecar", 'expected_output' => "true", 'is_hidden' => 1],
            ['input' => "coderoom", 'expected_output' => "false", 'is_hidden' => 1],
        ],
    ],
];

$chalMap = [];
foreach ($challenges as $c) {
    $chk = $pdo->prepare('SELECT challenge_id FROM challenges WHERE room_id = ? AND title = ?');
    $chk->execute([$c['room_id'], $c['title']]);
    $chalId = $chk->fetchColumn();

    if (!$chalId) {
        $ins = $pdo->prepare('INSERT INTO challenges (room_id, title, description, language, difficulty, starter_code, deadline, rubrics_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
        $ins->execute([$c['room_id'], $c['title'], $c['description'], $c['language'], $c['difficulty'], $c['starter_code'], $c['deadline'], $rubricsJson]);
        $chalId = (int)$pdo->lastInsertId();

        $tcIns = $pdo->prepare('INSERT INTO test_cases (challenge_id, input, expected_output, is_hidden) VALUES (?, ?, ?, ?)');
        foreach ($c['test_cases'] as $tc) {
            $tcIns->execute([$chalId, $tc['input'], $tc['expected_output'], $tc['is_hidden']]);
        }
    } else {
        $upd = $pdo->prepare('UPDATE challenges SET difficulty = ?, starter_code = ?, rubrics_json = ? WHERE challenge_id = ?');
        $upd->execute([$c['difficulty'], $c['starter_code'], $rubricsJson, $chalId]);
    }
    $chalMap[$c['title']] = (int)$chalId;
}
echo "✓ Challenges seeded with starter code, rubrics, and visible/hidden test cases\n";

// 6. Submissions & Activity Logs
$twoSumId = $chalMap['Two Sum Problem'];
$student1Id = $userMap['student1@wmsu.edu.ph'];
$student2Id = $userMap['student2@wmsu.edu.ph'];

$solutionCode = <<<PY
import sys

lines = sys.stdin.read().strip().split('\\n')
if len(lines) >= 2:
    nums = list(map(int, lines[0].split()))
    target = int(lines[1].strip())
    seen = {}
    found = False
    for i, n in enumerate(nums):
        diff = target - n
        if diff in seen:
            print(f"{seen[diff]} {i}")
            found = True
            break
        seen[n] = i
PY;

$rubricScores1 = ['correctness' => 60, 'efficiency' => 20, 'style' => 10, 'edge_cases' => 10];
[$auto1, $manual1] = rubric_split(rubric_decode($rubricsJson), $rubricScores1);

$subCheck = $pdo->prepare('SELECT submission_id FROM submissions WHERE challenge_id = ? AND student_id = ?');
$subCheck->execute([$twoSumId, $student1Id]);
$sub1Id = $subCheck->fetchColumn();

if (!$sub1Id) {
    // Follows the real lifecycle: submitted -> test results -> review -> reviewed.
    $pdo->beginTransaction();
    $pdo->prepare('INSERT INTO submissions (challenge_id, student_id, code, status, submitted_at) VALUES (?, ?, ?, "submitted", NOW())')
        ->execute([$twoSumId, $student1Id, $solutionCode]);
    $sub1Id = (int)$pdo->lastInsertId();

    $tcStmt = $pdo->prepare('SELECT test_case_id FROM test_cases WHERE challenge_id = ?');
    $tcStmt->execute([$twoSumId]);
    $trIns = $pdo->prepare('INSERT INTO test_results (submission_id, test_case_id, challenge_id, passed) VALUES (?, ?, ?, 1)');
    foreach ($tcStmt->fetchAll(PDO::FETCH_COLUMN) as $tcId) {
        $trIns->execute([$sub1Id, $tcId, $twoSumId]);
    }

    $logIns = $pdo->prepare('INSERT INTO activity_logs (submission_id, event_type, event_count) VALUES (?, ?, ?)');
    $logIns->execute([$sub1Id, 'tab_switch', 1]);
    $logIns->execute([$sub1Id, 'window_blur', 1]);

    $pdo->prepare('INSERT INTO reviews (submission_id, reviewed_by, feedback) VALUES (?, ?, ?)')
        ->execute([$sub1Id, $profId, 'Excellent O(n) solution using hash map! Clean implementation and passes all visible and hidden tests.']);
    $pdo->prepare('UPDATE submissions SET status = "reviewed", auto_score = ?, manual_score = ?, final_score = ?, rubric_scores_json = ? WHERE submission_id = ?')
        ->execute([$auto1, $manual1, min(100, $auto1 + $manual1), json_encode($rubricScores1), $sub1Id]);
    $pdo->commit();
}

echo "✓ Submissions, test results, reviews, and anti-cheating telemetry seeded\n";

echo "\n============================================\n";
echo "DATABASE SEEDING COMPLETE!\n";
echo "============================================\n";
