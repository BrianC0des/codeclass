<?php
declare(strict_types=1);

require_once __DIR__ . '/../src/db.php';
require_once __DIR__ . '/../src/grader.php';

$pdo = get_db();

echo "Seeding CodeRoom database with comprehensive sample data (Phases 2-7)...\n";

// 0. Seed Institutions
$instCount = (int)$pdo->query('SELECT COUNT(*) FROM institutions')->fetchColumn();
if ($instCount === 0) {
    $insInst = $pdo->prepare('INSERT INTO institutions (name, short_name, domain, plan_tier, max_students, status) VALUES (?, ?, ?, ?, ?, ?)');
    $insInst->execute(['Western Mindanao State University', 'WMSU', 'wmsu.edu.ph', 'institutional', 10000, 'active']);
    $insInst->execute(['Ateneo de Zamboanga University', 'ADZU', 'adzu.edu.ph', 'college', 1500, 'active']);
    $insInst->execute(['Zamboanga Peninsula Polytechnic State University', 'ZPPSU', 'zppsu.edu.ph', 'department', 500, 'trial']);
    echo "✓ Seeded default institutions\n";
}
$wmsuId = (int)$pdo->query("SELECT id FROM institutions WHERE domain = 'wmsu.edu.ph'")->fetchColumn();
if ($wmsuId <= 0) {
    fwrite(STDERR, "No institution is registered for wmsu.edu.ph.\n");
    exit(1);
}


// 1. System Settings
$settings = [
    'term_mode'   => 'manual',
    'school_year' => '2026-2027',
    'semester'    => '1st Semester',
];
$stmt = $pdo->prepare('INSERT INTO system_settings (setting_key, setting_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)');
foreach ($settings as $k => $v) {
    $stmt->execute([$k, $v]);
}
echo "✓ System settings configured (SY 2026-2027 · 1st Semester)\n";

// 2. Users
$users = [
    [
        'first_name'     => 'System',
        'middle_name'    => null,
        'last_name'      => 'Administrator',
        'email'          => 'admin@wmsu.edu.ph',
        'password'       => 'admin123',
        'role'           => 'professor',
        'is_admin'       => 1,
        'student_number' => null,
        'program'        => 'BSCS',
        'year_level'     => null,
        'section'        => null,
        'institution_id' => $wmsuId,
    ],
    [
        'first_name'     => 'Alan',
        'middle_name'    => 'M.',
        'last_name'      => 'Turing',
        'email'          => 'prof@wmsu.edu.ph',
        'password'       => 'prof123',
        'role'           => 'professor',
        'is_admin'       => 0,
        'student_number' => null,
        'program'        => 'BSCS',
        'year_level'     => null,
        'section'        => null,
        'institution_id' => $wmsuId,
    ],
    [
        'first_name'     => 'John',
        'middle_name'    => 'D.',
        'last_name'      => 'Doe',
        'email'          => 'student1@wmsu.edu.ph',
        'password'       => 'password123',
        'role'           => 'student',
        'is_admin'       => 0,
        'student_number' => '2023-01001',
        'program'        => 'BSCS',
        'year_level'     => '2nd Year',
        'section'        => 'BSCS 2B',
        'institution_id' => $wmsuId,
    ],
    [
        'first_name'     => 'Jane',
        'middle_name'    => 'A.',
        'last_name'      => 'Smith',
        'email'          => 'student2@wmsu.edu.ph',
        'password'       => 'password123',
        'role'           => 'student',
        'is_admin'       => 0,
        'student_number' => '2023-01002',
        'program'        => 'BSIT',
        'year_level'     => '2nd Year',
        'section'        => 'BSIT 2A',
        'institution_id' => $wmsuId,
    ],
    [
        'first_name'     => 'Carlos',
        'middle_name'    => 'B.',
        'last_name'      => 'Santos',
        'email'          => 'student3@wmsu.edu.ph',
        'password'       => 'password123',
        'role'           => 'student',
        'is_admin'       => 0,
        'student_number' => '2023-01003',
        'program'        => 'ACT-AD',
        'year_level'     => '2nd Year',
        'section'        => 'ACT-AD 2A',
        'institution_id' => $wmsuId,
    ],
];

$userMap = []; // email => user_id

foreach ($users as $u) {
    $hash = password_hash($u['password'], PASSWORD_DEFAULT);
    $check = $pdo->prepare('SELECT user_id FROM users WHERE email = ?');
    $check->execute([$u['email']]);
    $existing = $check->fetchColumn();

    if ($existing) {
        $upd = $pdo->prepare('
            UPDATE users SET
                first_name = ?, middle_name = ?, last_name = ?, password_hash = ?,
                role = ?, is_admin = ?, student_number = ?, program = ?, year_level = ?, section = ?,
                institution_id = ?, is_verified = 1
            WHERE user_id = ?
        ');
        $upd->execute([
            $u['first_name'], $u['middle_name'], $u['last_name'], $hash,
            $u['role'], $u['is_admin'], $u['student_number'], $u['program'], $u['year_level'], $u['section'],
            $u['institution_id'], $existing
        ]);
        $userMap[$u['email']] = (int)$existing;
    } else {
        $ins = $pdo->prepare('
            INSERT INTO users (first_name, middle_name, last_name, email, password_hash, role, is_admin, student_number, program, year_level, section, institution_id, is_verified)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
        ');
        $ins->execute([
            $u['first_name'], $u['middle_name'], $u['last_name'], $u['email'], $hash,
            $u['role'], $u['is_admin'], $u['student_number'], $u['program'], $u['year_level'], $u['section'],
            $u['institution_id']
        ]);
        $userMap[$u['email']] = (int)$pdo->lastInsertId();
    }
}
echo "✓ Users seeded (Admin, Professor, and 3 Students with BSCS, BSIT, ACT-AD programs)\n";

$profId = $userMap['prof@wmsu.edu.ph'];

// 3. Rooms
$rooms = [
    [
        'name'         => 'CS 211 - Data Structures & Algorithms',
        'subject_code' => 'CS 211',
        'program'      => 'BSCS',
        'join_code'    => 'CS211A',
        'school_year'  => '2026-2027',
        'semester'     => '1st Semester',
        'year_level'   => '2nd Year',
        'section'      => 'BSCS 2B',
    ],
    [
        'name'         => 'CC 102 - Computer Programming 2 (OOP)',
        'subject_code' => 'CC 102',
        'program'      => 'BSIT',
        'join_code'    => 'CC102B',
        'school_year'  => '2026-2027',
        'semester'     => '1st Semester',
        'year_level'   => '1st Year',
        'section'      => 'BSIT 1A',
    ],
];

$roomMap = []; // join_code => room_id
foreach ($rooms as $r) {
    $check = $pdo->prepare('SELECT room_id FROM rooms WHERE join_code = ?');
    $check->execute([$r['join_code']]);
    $id = $check->fetchColumn();
    if (!$id) {
        $ins = $pdo->prepare('
            INSERT INTO rooms (created_by, name, subject_code, program, join_code, school_year, semester, year_level, section, institution_id)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
        ');
        $ins->execute([
            $profId, $r['name'], $r['subject_code'], $r['program'], $r['join_code'], $r['school_year'], $r['semester'], $r['year_level'], $r['section']
        ]);
        $id = $pdo->lastInsertId();
    } else {
        $upd = $pdo->prepare('UPDATE rooms SET subject_code = ?, program = ? WHERE room_id = ?');
        $upd->execute([$r['subject_code'], $r['program'], $id]);
    }
    $roomMap[$r['join_code']] = (int)$id;
}
echo "✓ Classrooms created: CS 211 (join code: CS211A) and CC 102 (join code: CC102B)\n";

// 4. Enrollments
$enrollStmt = $pdo->prepare('INSERT IGNORE INTO enrollments (room_id, student_id) VALUES (?, ?)');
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

$rubricScores1 = json_encode([
    'correctness' => 60,
    'efficiency'  => 20,
    'style'       => 10,
    'edge_cases'  => 10,
], JSON_UNESCAPED_SLASHES);

$subCheck = $pdo->prepare('SELECT submission_id FROM submissions WHERE challenge_id = ? AND student_id = ?');
$subCheck->execute([$twoSumId, $student1Id]);
$sub1Id = $subCheck->fetchColumn();

if (!$sub1Id) {
    $insSub = $pdo->prepare('
        INSERT INTO submissions (challenge_id, student_id, code, status, final_score, rubric_scores_json, submitted_at)
        VALUES (?, ?, ?, "reviewed", 100, ?, NOW())
    ');
    $insSub->execute([$twoSumId, $student1Id, $solutionCode, $rubricScores1]);
    $sub1Id = (int)$pdo->lastInsertId();

    $tcStmt = $pdo->prepare('SELECT test_case_id FROM test_cases WHERE challenge_id = ?');
    $tcStmt->execute([$twoSumId]);
    $tcs = $tcStmt->fetchAll(PDO::FETCH_COLUMN);

    $trIns = $pdo->prepare('INSERT INTO test_results (submission_id, test_case_id, passed) VALUES (?, ?, 1)');
    foreach ($tcs as $tcId) {
        $trIns->execute([$sub1Id, $tcId]);
    }

    $logIns = $pdo->prepare('INSERT INTO activity_logs (submission_id, event_type, event_count) VALUES (?, ?, ?)');
    $logIns->execute([$sub1Id, 'tab_switch', 1]);
    $logIns->execute([$sub1Id, 'window_blur', 1]);

    $revIns = $pdo->prepare('INSERT INTO reviews (submission_id, reviewed_by, feedback) VALUES (?, ?, ?)');
    $revIns->execute([$sub1Id, $profId, 'Excellent O(n) solution using hash map! Clean implementation and passes all visible and hidden tests.']);
}

echo "✓ Submissions, test results, reviews, and anti-cheating telemetry seeded\n";

echo "\n============================================\n";
echo "DATABASE SEEDING COMPLETE!\n";
echo "============================================\n";
