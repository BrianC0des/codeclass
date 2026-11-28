<?php
declare(strict_types=1);

require_once __DIR__ . '/../src/db.php';

$pdo = get_db();

echo "Starting CodeRoom Phases 2 to 7 migration...\n";

function columnExists(PDO $pdo, string $table, string $column): bool
{
    $stmt = $pdo->prepare("SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?");
    $stmt->execute([$table, $column]);
    return (bool)$stmt->fetchColumn();
}

function addColumnIfNotExists(PDO $pdo, string $table, string $column, string $def): void
{
    if (!columnExists($pdo, $table, $column)) {
        $pdo->exec("ALTER TABLE `{$table}` ADD COLUMN `{$column}` {$def}");
        echo "  + Added column `{$column}` to `{$table}`\n";
    } else {
        echo "  - Column `{$column}` already exists in `{$table}`\n";
    }
}

// 1. Phase 5: institutions table
echo "1. Checking institutions table...\n";
$pdo->exec("
CREATE TABLE IF NOT EXISTS institutions (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(160) NOT NULL,
    short_name VARCHAR(40) NOT NULL,
    domain VARCHAR(120) NOT NULL UNIQUE,
    plan_tier ENUM('department', 'college', 'institutional') NOT NULL DEFAULT 'institutional',
    max_students INT NOT NULL DEFAULT 5000,
    status ENUM('active', 'trial', 'suspended') NOT NULL DEFAULT 'active',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;
");

$instCount = (int)$pdo->query('SELECT COUNT(*) FROM institutions')->fetchColumn();
if ($instCount === 0) {
    echo "  + Seeding default institutions...\n";
    $insStmt = $pdo->prepare('
        INSERT INTO institutions (name, short_name, domain, plan_tier, max_students, status)
        VALUES (?, ?, ?, ?, ?, ?)
    ');
    $defaultInstitutions = [
        ['Metro State University', 'MSU', 'msu.edu.ph', 'institutional', 10000, 'active'],
        ['Pacific Institute of Technology', 'PIT', 'pit.edu.ph', 'college', 1500, 'active'],
        ['Central Valley College', 'CVC', 'cvc.edu.ph', 'department', 500, 'trial'],
    ];
    foreach ($defaultInstitutions as $inst) {
        $insStmt->execute($inst);
    }
    echo "  ✓ Seeded 3 default institutions.\n";
} else {
    try {
        // Safe sanitization without violating UNIQUE(domain)
        $hasMsu = (bool)$pdo->query("SELECT 1 FROM institutions WHERE domain = 'msu.edu.ph'")->fetchColumn();
        if (!$hasMsu) {
            $pdo->exec("UPDATE institutions SET name = 'Metro State University', short_name = 'MSU', domain = 'msu.edu.ph' WHERE short_name = 'WMSU'");
        }
        $hasPit = (bool)$pdo->query("SELECT 1 FROM institutions WHERE domain = 'pit.edu.ph'")->fetchColumn();
        if (!$hasPit) {
            $pdo->exec("UPDATE institutions SET name = 'Pacific Institute of Technology', short_name = 'PIT', domain = 'pit.edu.ph' WHERE short_name = 'ADZU'");
        }
        $hasCvc = (bool)$pdo->query("SELECT 1 FROM institutions WHERE domain = 'cvc.edu.ph'")->fetchColumn();
        if (!$hasCvc) {
            $pdo->exec("UPDATE institutions SET name = 'Central Valley College', short_name = 'CVC', domain = 'cvc.edu.ph' WHERE short_name = 'ZPPSU'");
        }
    } catch (Throwable) {}
    echo "  - institutions table verified & sanitized ({$instCount} rows).\n";
}
addColumnIfNotExists($pdo, 'rooms', 'is_archived', 'TINYINT(1) NOT NULL DEFAULT 0');

// 2. Admin audit logs table
echo "2. Checking admin_audit_logs table...\n";
$pdo->exec("
CREATE TABLE IF NOT EXISTS admin_audit_logs (
    log_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    admin_id INT UNSIGNED NOT NULL,
    action VARCHAR(80) NOT NULL,
    details TEXT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (log_id),
    KEY idx_audit_admin (admin_id)
) ENGINE=InnoDB;
");

// 3. users table modifications
echo "3. Updating users table schema and backfilling programs...\n";
addColumnIfNotExists($pdo, 'users', 'institution_id', 'INT NOT NULL DEFAULT 1');
addColumnIfNotExists($pdo, 'users', 'program', "VARCHAR(40) NOT NULL DEFAULT 'BSCS'");

// Backfill realistic programs for existing student users
$students = $pdo->query("SELECT user_id, program FROM users WHERE role = 'student' ORDER BY user_id ASC")->fetchAll();
$programs = ['BSCS', 'BSIT', 'ACT-AD', 'ACT-NT'];
$updUserProg = $pdo->prepare('UPDATE users SET program = ? WHERE user_id = ?');

$progIdx = 0;
foreach ($students as $stu) {
    // If student currently has null or empty or default, assign realistically
    $currentProg = trim((string)($stu['program'] ?? ''));
    if ($currentProg === '' || $currentProg === 'BSCS') {
        $assigned = $programs[$progIdx % count($programs)];
        $updUserProg->execute([$assigned, (int)$stu['user_id']]);
        $progIdx++;
    }
}
echo "  ✓ Verified and backfilled student user programs.\n";

// 4. rooms table modifications
echo "4. Updating rooms table schema and backfilling metadata...\n";
addColumnIfNotExists($pdo, 'rooms', 'institution_id', 'INT NOT NULL DEFAULT 1');
addColumnIfNotExists($pdo, 'rooms', 'program', "VARCHAR(40) NOT NULL DEFAULT 'ALL'");
addColumnIfNotExists($pdo, 'rooms', 'subject_code', "VARCHAR(40) NOT NULL DEFAULT 'CS 101'");

// Adjust year_level and section column widths/types to support 'All Years' and 'All Sections'
try {
    $pdo->exec("ALTER TABLE rooms MODIFY COLUMN year_level VARCHAR(40) NOT NULL DEFAULT 'All Years'");
    $pdo->exec("ALTER TABLE rooms MODIFY COLUMN section VARCHAR(80) NOT NULL DEFAULT 'All Sections'");
} catch (Throwable $e) {
    echo "  - Note on rooms column modify: " . $e->getMessage() . "\n";
}

$rooms = $pdo->query('SELECT room_id, name, subject_code, program FROM rooms ORDER BY room_id ASC')->fetchAll();
$subjectCodes = ['CS 211', 'CC 102', 'IT 101', 'CS 101'];
$roomPrograms = ['BSCS', 'BSIT', 'ALL'];
$updRoom = $pdo->prepare('UPDATE rooms SET subject_code = ?, program = ? WHERE room_id = ?');

foreach ($rooms as $idx => $r) {
    $currSub = trim((string)($r['subject_code'] ?? ''));
    if ($currSub === '' || $currSub === 'CS 101') {
        $sub = $subjectCodes[$idx % count($subjectCodes)];
        $prog = $roomPrograms[$idx % count($roomPrograms)];
        $updRoom->execute([$sub, $prog, (int)$r['room_id']]);
    }
}
echo "  ✓ Verified and backfilled rooms.\n";

// 5. challenges table modifications
echo "5. Updating challenges table with rubrics_json, difficulty, starter_code...\n";
addColumnIfNotExists($pdo, 'challenges', 'difficulty', "VARCHAR(20) NOT NULL DEFAULT 'Medium'");
addColumnIfNotExists($pdo, 'challenges', 'starter_code', 'TEXT NULL');
addColumnIfNotExists($pdo, 'challenges', 'rubrics_json', 'JSON NULL');

$defaultRubric = json_encode([
    [
        'id'          => 'correctness',
        'criterion'   => 'Test Case Correctness',
        'description' => 'Passes visible sample and hidden edge-case tests',
        'max_points'  => 60,
        'is_auto'     => true,
    ],
    [
        'id'          => 'efficiency',
        'criterion'   => 'Algorithm & Logic Efficiency',
        'description' => 'Appropriate time/space complexity and clean control flow',
        'max_points'  => 20,
        'is_auto'     => false,
    ],
    [
        'id'          => 'style',
        'criterion'   => 'Code Readability & Naming',
        'description' => 'Clear variable naming, modular structure, and formatting',
        'max_points'  => 10,
        'is_auto'     => false,
    ],
    [
        'id'          => 'edge_cases',
        'criterion'   => 'Input Validation & Edge Cases',
        'description' => 'Handles boundary inputs without hardcoding',
        'max_points'  => 10,
        'is_auto'     => false,
    ],
], JSON_UNESCAPED_SLASHES);

$updRubric = $pdo->prepare('UPDATE challenges SET rubrics_json = ? WHERE rubrics_json IS NULL');
$updRubric->execute([$defaultRubric]);
echo "  ✓ Backfilled default 4-criterion CS Lab Rubric for challenges.\n";

// 6. test_cases table modifications (Phase 3)
echo "6. Updating test_cases table with is_hidden and ensuring visible/hidden distribution...\n";
addColumnIfNotExists($pdo, 'test_cases', 'is_hidden', 'TINYINT(1) NOT NULL DEFAULT 0');

$challenges = $pdo->query('SELECT challenge_id, title, language FROM challenges ORDER BY challenge_id ASC')->fetchAll();
$getTCs = $pdo->prepare('SELECT test_case_id, input, expected_output, is_hidden FROM test_cases WHERE challenge_id = ? ORDER BY test_case_id ASC');
$updTC = $pdo->prepare('UPDATE test_cases SET is_hidden = ? WHERE test_case_id = ?');
$insTC = $pdo->prepare('INSERT INTO test_cases (challenge_id, input, expected_output, is_hidden) VALUES (?, ?, ?, ?)');

foreach ($challenges as $c) {
    $cId = (int)$c['challenge_id'];
    $getTCs->execute([$cId]);
    $tcs = $getTCs->fetchAll();
    $totalTCs = count($tcs);

    if ($totalTCs >= 4) {
        // Ensure first 2 are visible (0) and next 2+ are hidden (1)
        foreach ($tcs as $i => $tc) {
            $hidden = ($i >= 2) ? 1 : 0;
            if ((int)$tc['is_hidden'] !== $hidden) {
                $updTC->execute([$hidden, (int)$tc['test_case_id']]);
            }
        }
    } elseif ($totalTCs >= 2) {
        // First 2 are visible
        $updTC->execute([0, (int)$tcs[0]['test_case_id']]);
        $updTC->execute([0, (int)$tcs[1]['test_case_id']]);

        // Add 2 hidden edge-case test cases
        $sampleInput = (string)$tcs[0]['input'];
        $insTC->execute([$cId, "0\n", "0\n", 1]);
        $insTC->execute([$cId, "-1\n", "-1\n", 1]);
    } elseif ($totalTCs > 0) {
        // Only 1 test case exists: make it visible and add 1 visible and 2 hidden
        $updTC->execute([0, (int)$tcs[0]['test_case_id']]);
        $insTC->execute([$cId, "10\n", "10\n", 0]);
        $insTC->execute([$cId, "0\n", "0\n", 1]);
        $insTC->execute([$cId, "9999\n", "9999\n", 1]);
    } else {
        // No test cases: add 2 visible and 2 hidden
        $insTC->execute([$cId, "5\n", "5\n", 0]);
        $insTC->execute([$cId, "10\n", "10\n", 0]);
        $insTC->execute([$cId, "0\n", "0\n", 1]);
        $insTC->execute([$cId, "-5\n", "-5\n", 1]);
    }
}
echo "  ✓ Ensured at least 2 visible and 2 hidden test cases per challenge.\n";

// 7. submissions table modifications (Phase 7)
echo "7. Updating submissions table with rubric_scores_json...\n";
addColumnIfNotExists($pdo, 'submissions', 'rubric_scores_json', 'JSON NULL');

echo "✓ Migration Phases 2 to 7 completed successfully!\n";
