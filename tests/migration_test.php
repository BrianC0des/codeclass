<?php
/**
 * Upgrade test: builds a throwaway database from tests/fixtures/schema_v12_legacy.sql (the schema as it
 * was before phase 13), fills it with representative legacy data, runs
 * scripts/migrate_phase13_academic_model.php and checks the result matches a clean install of db/schema.sql.
 * Never touches `coderoom` or `coderoom_test`. Run: php tests/migration_test.php [--keep]
 */
declare(strict_types=1);

$root = dirname(__DIR__);
$c = (require "$root/config.php")['db'];
$opts = [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC];
$dsn = "mysql:host={$c['host']};port={$c['port']};charset=utf8mb4";
$server = new PDO($dsn, $c['user'], $c['pass'], $opts);
$tag = bin2hex(random_bytes(4));
$legacyDb = "coderoom_schema_upgrade_$tag";
$cleanDb = "coderoom_schema_clean_$tag";
foreach ([$legacyDb, $cleanDb] as $d) {
    $server->exec("CREATE DATABASE `$d` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
}
register_shutdown_function(static function () use ($server, $legacyDb, $cleanDb, $argv) {
    if (!in_array('--keep', $argv, true)) {
        foreach ([$legacyDb, $cleanDb] as $d) {
            str_starts_with($d, 'coderoom_schema_') && $server->exec("DROP DATABASE IF EXISTS `$d`");
        }
    }
});
function load(PDO $pdo, string $sql): void
{
    $st = $pdo->query($sql);
    while ($st->nextRowset()) { /* surface errors */ }
}
$pass = $fail = 0;
function ok(string $name, bool $cond, mixed $detail = null): void
{
    global $pass, $fail;
    $cond ? $pass++ : $fail++;
    echo $cond ? "  ok    $name\n" : "  FAIL  $name " . json_encode($detail) . "\n";
}
function migrate(array $args = []): array
{
    global $root, $legacyDb;
    $p = proc_open([PHP_BINARY, "$root/scripts/migrate_phase13_academic_model.php", ...$args], [1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes, $root,
        ['CODEROOM_DB_NAME' => $legacyDb] + getenv());
    $out = stream_get_contents($pipes[1]) . stream_get_contents($pipes[2]);
    return [proc_close($p), $out];
}

// Legacy fixture: strip its DROP/CREATE/USE header so it loads into the throwaway database only.
$fixture = (string)file_get_contents("$root/tests/fixtures/schema_v12_legacy.sql");
$fixture = preg_replace('/^(DROP DATABASE IF EXISTS|CREATE DATABASE|USE) coderoom\b[^;]*;\s*$/m', '', $fixture, -1, $n);
if ($n !== 3) {
    throw new RuntimeException('legacy fixture header not recognised');
}
$old = new PDO("$dsn;dbname=$legacyDb", $c['user'], $c['pass'], $opts);
load($old, $fixture);
$h = password_hash('x', PASSWORD_DEFAULT);
$old->exec("INSERT INTO system_settings (setting_key, setting_value) VALUES ('term_mode:1','manual'),('school_year:1','2026-2027'),('semester:1','1st Semester')");
$u = $old->prepare('INSERT INTO users (user_id, institution_id, first_name, last_name, email, password_hash, role, is_admin, student_number, program, year_level, section, is_verified)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)');
foreach ([
    [1, 1, 'Ada', 'Admin', 'admin@wmsu.edu.ph', 'professor', 1, null, 'BSCS', null, null],
    [2, 1, 'Pia', 'Prof', 'prof@wmsu.edu.ph', 'professor', 0, null, 'BSCS', null, null],
    [3, 1, 'Ace', 'Adminprof', 'adminprof@wmsu.edu.ph', 'professor', 1, null, 'BSIT', null, null],
    [4, 1, 'Sam', 'Stu', 's1@wmsu.edu.ph', 'student', 0, '2024-0001', 'BSCS', '2nd Year', 'BSCS 2A'],
    [5, 1, 'Tia', 'Stu', 's2@wmsu.edu.ph', 'student', 0, '2024-0002', 'BSCS', '2nd Year', 'BSCS 2A'],
    [6, 2, 'Oli', 'Other', 'o@adzu.edu.ph', 'student', 0, '2024-0003', 'BSIT', '1st Year', null],
] as [$id, $inst, $f, $l, $e, $role, $adm, $num, $prog, $yr, $sec]) {
    $u->execute([$id, $inst, $f, $l, $e, $h, $role, $adm, $num, $prog, $yr, $sec]);
}
$old->exec("INSERT INTO rooms (room_id, institution_id, created_by, name, join_code, program, subject_code, school_year, semester, year_level, section, is_archived) VALUES
    (1, 1, 2, 'Data Structures', 'JOIN0001', 'BSCS', 'CS 211', '2026-2027', '1st Semester', '2nd Year', 'BSCS 2A', 0),
    (2, 1, 3, 'Old Web Class', 'JOIN0002', 'ALL', 'IT 101', '2025-2026', '2nd Semester', 'All Years', 'All Sections', 1),
    (3, 1, 2, 'Bad Term', 'JOIN0003', 'BSCS', 'CS 999', 'not-a-year', '1st Semester', '3rd Year', 'BSCS 3B', 0)");
$old->exec('INSERT INTO enrollments (room_id, student_id) VALUES (1, 4), (1, 5), (2, 4)');
$rubric = json_encode([
    ['id' => 'tests', 'criterion' => 'Tests', 'max_points' => 60, 'is_auto' => true],
    ['id' => 'style', 'criterion' => 'Style', 'max_points' => 40, 'is_auto' => false, 'levels' => []],
]);
$old->prepare("INSERT INTO challenges (challenge_id, room_id, title, description, language, deadline, rubrics_json, target_section, starts_at) VALUES
    (1, 1, 'Stack', 'd', 'Python', '2030-01-01 00:00:00', ?, 'ALL', '2031-01-01 00:00:00'),
    (2, 1, 'Queue', 'd', 'C++', '2030-01-01 00:00:00', NULL, 'BSCS 2A', NULL)")->execute([$rubric]);
$old->exec("INSERT INTO test_cases (test_case_id, challenge_id, input, expected_output) VALUES (1, 1, '1', '1'), (2, 1, '2', '2'), (3, 2, '3', '3')");
$old->prepare("INSERT INTO submissions (submission_id, challenge_id, student_id, code, status, final_score, rubric_scores_json, submitted_at) VALUES
    (1, 1, 4, 'print(1)', 'reviewed', 90, ?, '2026-12-01 10:00:00'),
    (2, 1, 5, 'print(2)', 'graded', 30, ?, NULL),
    (3, 2, 4, 'draft', 'in_progress', 50, NULL, NULL)")->execute([
    json_encode(['tests' => 60, 'style' => 30]), json_encode(['tests' => 30]),
]);
$old->exec('INSERT INTO test_results (submission_id, test_case_id, passed) VALUES (1, 1, 1), (1, 2, 1), (2, 1, 1), (2, 2, 0)');
$old->exec("INSERT INTO reviews (submission_id, reviewed_by, feedback) VALUES (1, 2, 'Nice')");
$old->exec("INSERT INTO activity_logs (submission_id, event_type, event_count) VALUES (1, 'tab_switch', 3)");
$old->exec("INSERT INTO room_posts (room_id, author_id, body) VALUES (1, 2, 'Welcome')");
$before = fn (string $t) => (int)$old->query("SELECT COUNT(*) FROM `$t`")->fetchColumn();
$counts = [];
foreach (['users', 'rooms', 'enrollments', 'challenges', 'test_cases', 'submissions', 'test_results', 'reviews', 'activity_logs', 'room_posts'] as $t) {
    $counts[$t] = $before($t);
}

echo "Dry run and safety\n";
[$rc, $out] = migrate(['--dry-run']);
ok('dry run succeeds', $rc === 0, $out);
ok('dry run warns about the admin who owns classrooms', str_contains($out, 'adminprof@wmsu.edu.ph'), $out);
ok('dry run changes nothing', (bool)$old->query("SHOW TABLES LIKE 'institutions'")->fetchColumn()
    && (bool)$old->query("SHOW COLUMNS FROM users LIKE 'is_admin'")->fetchColumn());
[$rc, $out] = migrate();
ok('refuses to apply without --backup-confirmed', $rc === 2, $out);
ok('refusal changes nothing', (bool)$old->query("SHOW COLUMNS FROM rooms LIKE 'created_by'")->fetchColumn());

echo "Apply\n";
[$rc, $out] = migrate(['--backup-confirmed']);
echo preg_replace('/^/m', '        ', trim($out)) . "\n";
ok('migration succeeds', $rc === 0, $out);
[$rc, $again] = migrate(['--backup-confirmed']);
ok('second run is a no-op', $rc === 0 && str_contains($again, 'already at version 13'), $again);

echo "Schema matches a clean install\n";
$clean = new PDO("$dsn;dbname=$cleanDb", $c['user'], $c['pass'], $opts);
load($clean, (string)file_get_contents("$root/db/schema.sql"));
$shape = static function (PDO $p): array {
    $s = [];
    foreach ($p->query('SELECT table_name t, column_name c, column_type ty, is_nullable n, generation_expression g FROM information_schema.columns WHERE table_schema = DATABASE()') as $r) {
        $s['columns'][] = "{$r['t']}.{$r['c']} {$r['ty']} {$r['n']} {$r['g']}";
    }
    foreach ($p->query("SELECT tc.table_name t, tc.constraint_name n, tc.constraint_type ty, COALESCE(rc.delete_rule, '') d,
            (SELECT GROUP_CONCAT(column_name ORDER BY ordinal_position) FROM information_schema.key_column_usage k
             WHERE k.table_schema = tc.table_schema AND k.table_name = tc.table_name AND k.constraint_name = tc.constraint_name) cols
        FROM information_schema.table_constraints tc
        LEFT JOIN information_schema.referential_constraints rc ON rc.constraint_schema = tc.table_schema AND rc.constraint_name = tc.constraint_name AND rc.table_name = tc.table_name
        WHERE tc.table_schema = DATABASE()") as $r) {
        $s['constraints'][] = "{$r['t']}.{$r['n']} {$r['ty']} {$r['d']} {$r['cols']}";
    }
    foreach ($p->query('SELECT table_name t, index_name i, GROUP_CONCAT(column_name ORDER BY seq_in_index) cols, MAX(non_unique) nu FROM information_schema.statistics WHERE table_schema = DATABASE() GROUP BY table_name, index_name') as $r) {
        $s['indexes'][] = "{$r['t']}.{$r['i']} {$r['cols']} {$r['nu']}";
    }
    foreach ($p->query('SELECT trigger_name AS trigger_name FROM information_schema.triggers WHERE trigger_schema = DATABASE()') as $r) {
        $s['triggers'][] = $r['trigger_name'];
    }
    foreach ($s as &$list) {
        sort($list);
    }
    return $s;
};
$a = $shape($old);
$b = $shape($clean);
foreach (['columns', 'constraints', 'indexes', 'triggers'] as $k) {
    ok("same $k as clean install (" . count($b[$k]) . ')', $a[$k] === $b[$k],
        ['only_upgraded' => array_values(array_diff($a[$k], $b[$k])), 'only_clean' => array_values(array_diff($b[$k], $a[$k]))]);
}

echo "Data preserved and mapped\n";
foreach ($counts as $t => $n) {
    ok("$t rows kept ($n)", (int)$old->query("SELECT COUNT(*) FROM `$t`")->fetchColumn() === $n);
}
$role = fn (int $id) => $old->query("SELECT role FROM users WHERE user_id = $id")->fetchColumn();
ok('admin without classrooms becomes role admin', $role(1) === 'admin');
ok('admin who owns classrooms stays a professor', $role(3) === 'professor');
ok('student from another former school kept', $role(6) === 'student');
ok('existing enrollments are active', (int)$old->query("SELECT COUNT(*) FROM enrollments WHERE status <> 'active' OR decided_at IS NULL")->fetchColumn() === 0);
$room = $old->query("SELECT r.professor_id, s.name, s.year_level, p.code, t.school_year, t.semester FROM rooms r JOIN section_offerings o ON o.offering_id = r.offering_id
    JOIN sections s ON s.section_id = o.section_id JOIN programs p ON p.program_id = s.program_id JOIN academic_terms t ON t.term_id = o.term_id WHERE r.room_id = 1")->fetch();
ok('classroom mapped to BSCS 2A in 2026-2027 1st sem', $room == ['professor_id' => 2, 'name' => '2A', 'year_level' => 2, 'code' => 'BSCS', 'school_year' => '2026-2027', 'semester' => '1st Semester'], $room);
ok('archived classroom keeps archive time', (bool)$old->query('SELECT archived_at FROM rooms WHERE room_id = 2')->fetchColumn());
ok('unparseable term falls back to the current term', (int)$old->query('SELECT t.is_current FROM rooms r JOIN section_offerings o ON o.offering_id = r.offering_id JOIN academic_terms t ON t.term_id = o.term_id WHERE r.room_id = 3')->fetchColumn() === 1);
ok('configured term became the current term', $old->query('SELECT CONCAT(school_year, " ", semester) FROM academic_terms WHERE is_current = 1')->fetchColumn() === '2026-2027 1st Semester');
ok('student profile section became an academic record', (int)$old->query('SELECT COUNT(*) FROM student_academic_records WHERE student_id IN (4, 5)')->fetchColumn() === 2);
$s1 = $old->query('SELECT auto_score, manual_score, final_score, status FROM submissions WHERE submission_id = 1')->fetch();
ok('reviewed score split into automatic 60 + manual 30', $s1 == ['auto_score' => 60, 'manual_score' => 30, 'final_score' => 90, 'status' => 'reviewed'], $s1);
ok('graded submission without submit time was stamped', (bool)$old->query('SELECT submitted_at FROM submissions WHERE submission_id = 2')->fetchColumn());
ok('draft score cleared', $old->query('SELECT final_score FROM submissions WHERE submission_id = 3')->fetchColumn() === null);
ok('test results carry their challenge', (int)$old->query('SELECT COUNT(*) FROM test_results WHERE challenge_id = 1')->fetchColumn() === 4);
ok('invalid challenge window repaired', $old->query('SELECT starts_at FROM challenges WHERE challenge_id = 1')->fetchColumn() === null);
ok('legacy term settings removed', (int)$old->query("SELECT COUNT(*) FROM system_settings WHERE setting_key LIKE 'term_mode%'")->fetchColumn() === 0);

echo "Protections active after upgrade\n";
$refused = static function (string $name, string $sql) use ($old) {
    try {
        $old->exec($sql);
        ok($name, false, 'accepted');
    } catch (PDOException) {
        ok($name, true);
    }
};
$refused('test cases locked on migrated graded challenge', "UPDATE test_cases SET expected_output = 'x' WHERE test_case_id = 1");
$refused('migrated reviewed submission cannot go back', "UPDATE submissions SET status = 'graded' WHERE submission_id = 1");
$refused('migrated classroom with challenges cannot be deleted', 'DELETE FROM rooms WHERE room_id = 1');
$refused('admin cannot own a classroom after upgrade', "INSERT INTO rooms (professor_id, offering_id, name, subject_code, join_code) SELECT 1, offering_id, 'X', 'X', 'NEWCODE1' FROM rooms WHERE room_id = 1");

echo "\n$pass passed, $fail failed\n";
exit($fail === 0 ? 0 : 1);
