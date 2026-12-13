<?php
/**
 * Clean-install schema test: loads db/schema.sql into a new throwaway database and exercises every
 * FK, CHECK and trigger protection with real SQL. Never touches `coderoom` or `coderoom_test`.
 * Run: php tests/schema_test.php [--keep]
 */
declare(strict_types=1);

$root = dirname(__DIR__);
$c = (require "$root/config.php")['db'];
$db = 'coderoom_schema_test_' . bin2hex(random_bytes(4));
$opts = [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC];
$server = new PDO("mysql:host={$c['host']};port={$c['port']};charset=utf8mb4", $c['user'], $c['pass'], $opts);
$server->exec("CREATE DATABASE `$db` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
register_shutdown_function(static function () use ($server, $db, $argv) {
    if (!in_array('--keep', $argv, true) && str_starts_with($db, 'coderoom_schema_test_')) {
        $server->exec("DROP DATABASE IF EXISTS `$db`");
    }
});
$pdo = new PDO("mysql:host={$c['host']};port={$c['port']};dbname=$db;charset=utf8mb4", $c['user'], $c['pass'], $opts);

$pass = $fail = 0;
function ok(string $name, bool $cond, mixed $detail = null): void
{
    global $pass, $fail;
    $cond ? $pass++ : $fail++;
    echo $cond ? "  ok    $name\n" : "  FAIL  $name " . json_encode($detail) . "\n";
}
/** Runs SQL that must be refused; passes when MySQL raises an error. */
function refused(string $name, string $sql, array $args = []): void
{
    global $pdo;
    try {
        $pdo->prepare($sql)->execute($args);
        ok($name, false, 'statement was accepted');
    } catch (PDOException $e) {
        ok($name, true);
    }
}
function accepted(string $name, string $sql, array $args = []): void
{
    global $pdo;
    try {
        $pdo->prepare($sql)->execute($args);
        ok($name, true);
    } catch (PDOException $e) {
        ok($name, false, $e->getMessage());
    }
}
function id(string $sql, array $args = []): int
{
    global $pdo;
    $pdo->prepare($sql)->execute($args);
    return (int)$pdo->lastInsertId();
}

echo "Install\n";
$st = $pdo->query((string)file_get_contents("$root/db/schema.sql"));
while ($st->nextRowset()) { /* surface errors from every statement */ }
$st = null;
$count = static fn (string $sql) => (int)$pdo->query($sql)->fetchColumn();
$tables = $count("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE'");
$triggers = $count('SELECT COUNT(*) FROM information_schema.triggers WHERE trigger_schema = DATABASE()');
$fks = $count("SELECT COUNT(*) FROM information_schema.table_constraints WHERE table_schema = DATABASE() AND constraint_type = 'FOREIGN KEY'");
$checks = $count("SELECT COUNT(*) FROM information_schema.table_constraints WHERE table_schema = DATABASE() AND constraint_type = 'CHECK'");
echo "  inventory: tables=$tables triggers=$triggers foreign_keys=$fks checks=$checks\n";
ok('17 tables', $tables === 17, $tables);
ok('no institutions table', $count("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'institutions'") === 0);
ok('no institution_id column anywhere', $count("SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND column_name = 'institution_id'") === 0);
ok('schema_version is 13', $pdo->query("SELECT setting_value FROM system_settings WHERE setting_key = 'schema_version'")->fetchColumn() === '13');

echo "Accounts and academic structure\n";
$h = password_hash('x', PASSWORD_DEFAULT);
$admin = id("INSERT INTO users (first_name,last_name,email,password_hash,role) VALUES ('A','A','a@x.test',?,'admin')", [$h]);
$prof = id("INSERT INTO users (first_name,last_name,email,password_hash,role) VALUES ('P','P','p@x.test',?,'professor')", [$h]);
$prof2 = id("INSERT INTO users (first_name,last_name,email,password_hash,role) VALUES ('Q','Q','q@x.test',?,'professor')", [$h]);
$stu = id("INSERT INTO users (first_name,last_name,email,password_hash,role,student_number) VALUES ('S','S','s@x.test',?,'student','2024-1')", [$h]);
$stu2 = id("INSERT INTO users (first_name,last_name,email,password_hash,role,student_number) VALUES ('T','T','t@x.test',?,'student','2024-2')", [$h]);
refused('student number only on students', "INSERT INTO users (first_name,last_name,email,password_hash,role,student_number) VALUES ('X','X','x@x.test',?,'professor','9')", [$h]);
refused('unknown role rejected', "INSERT INTO users (first_name,last_name,email,password_hash,role) VALUES ('X','X','x2@x.test',?,'superuser')", [$h]);
refused('duplicate email rejected', "INSERT INTO users (first_name,last_name,email,password_hash) VALUES ('X','X','s@x.test',?)", [$h]);

$bscs = id("INSERT INTO programs (code,name) VALUES ('BSCS','Computer Science')");
$t1 = id("INSERT INTO academic_terms (school_year,semester,is_current) VALUES ('2025-2026','2nd Semester',0)");
$t2 = id("INSERT INTO academic_terms (school_year,semester,is_current) VALUES ('2026-2027','1st Semester',1)");
refused('school year must be consecutive years', "INSERT INTO academic_terms (school_year,semester) VALUES ('2026-2029','Summer')");
refused('only one current term', "INSERT INTO academic_terms (school_year,semester,is_current) VALUES ('2027-2028','Summer',1)");
refused('duplicate term rejected', "INSERT INTO academic_terms (school_year,semester) VALUES ('2026-2027','1st Semester')");
$sec = id("INSERT INTO sections (program_id,year_level,name) VALUES (?,2,'2A')", [$bscs]);
refused('year level bounded', "INSERT INTO sections (program_id,year_level,name) VALUES (?,9,'9A')", [$bscs]);
$off1 = id('INSERT INTO section_offerings (section_id,term_id) VALUES (?,?)', [$sec, $t1]);
$off2 = id('INSERT INTO section_offerings (section_id,term_id) VALUES (?,?)', [$sec, $t2]);
accepted('student record for a term', 'INSERT INTO student_academic_records (student_id,offering_id,term_id) VALUES (?,?,?)', [$stu, $off1, $t1]);
refused('record term must match the offering term', 'INSERT INTO student_academic_records (student_id,offering_id,term_id) VALUES (?,?,?)', [$stu, $off1, $t2]);
refused('academic record only for students', 'INSERT INTO student_academic_records (student_id,offering_id,term_id) VALUES (?,?,?)', [$prof, $off2, $t2]);
refused('one record per student per term', 'INSERT INTO student_academic_records (student_id,offering_id,term_id) VALUES (?,?,?)', [$stu, $off1, $t1]);
accepted('close a past term', "UPDATE academic_terms SET status='closed' WHERE term_id=?", [$t1]);
refused('closed term records cannot be deleted', 'DELETE FROM student_academic_records WHERE term_id=?', [$t1]);
refused('closed term cannot be reopened', "UPDATE academic_terms SET status='open' WHERE term_id=?", [$t1]);
refused('closed term cannot become current', "UPDATE academic_terms SET is_current=1 WHERE term_id=?", [$t1]);
refused('no new records in a closed term', 'INSERT INTO student_academic_records (student_id,offering_id,term_id) VALUES (?,?,?)', [$stu2, $off1, $t1]);
refused('program with sections cannot be deleted', 'DELETE FROM programs WHERE program_id=?', [$bscs]);

echo "Classrooms and enrollment\n";
refused('classroom owner must be a professor', "INSERT INTO rooms (professor_id,offering_id,name,subject_code,join_code) VALUES (?,?,'R','CS1','AAAA1111')", [$stu, $off2]);
refused('admin cannot own a classroom', "INSERT INTO rooms (professor_id,offering_id,name,subject_code,join_code) VALUES (?,?,'R','CS1','AAAA1112')", [$admin, $off2]);
$room = id("INSERT INTO rooms (professor_id,offering_id,name,subject_code,join_code) VALUES (?,?,'R','CS1','ROOM0001')", [$prof, $off2]);
$room2 = id("INSERT INTO rooms (professor_id,offering_id,name,subject_code,join_code) VALUES (?,?,'R2','CS2','ROOM0002')", [$prof2, $off2]);
refused('archived flag needs archived_at', 'UPDATE rooms SET is_archived=1 WHERE room_id=?', [$room]);
refused('professor of a classroom cannot change role while owning it', "UPDATE users SET role='student' WHERE user_id=?", [$prof]);
refused('classroom ownership cannot be transferred', 'UPDATE rooms SET professor_id=? WHERE room_id=?', [$prof2, $room]);
refused('only students enroll', 'INSERT INTO enrollments (room_id,student_id) VALUES (?,?)', [$room, $prof2]);
$enr = id('INSERT INTO enrollments (room_id,student_id) VALUES (?,?)', [$room, $stu]);
ok('enrollment starts pending', $pdo->query("SELECT status FROM enrollments WHERE enrollment_id=$enr")->fetchColumn() === 'pending');
refused('decided status needs decided_at', "UPDATE enrollments SET status='active' WHERE enrollment_id=?", [$enr]);
refused('pending cannot jump to removed', "UPDATE enrollments SET status='removed', decided_at=NOW() WHERE enrollment_id=?", [$enr]);
refused('one enrollment row per student per class', 'INSERT INTO enrollments (room_id,student_id) VALUES (?,?)', [$room, $stu]);
$enr2 = id('INSERT INTO enrollments (room_id,student_id) VALUES (?,?)', [$room, $stu2]);
accepted('approve pending enrollment', "UPDATE enrollments SET status='active', decided_at=NOW() WHERE enrollment_id=?", [$enr]);
refused('cannot move an enrollment to another class', 'UPDATE enrollments SET room_id=? WHERE enrollment_id=?', [$room2, $enr]);
refused('student cannot change role while enrolled', "UPDATE users SET role='professor' WHERE user_id=?", [$stu]);

echo "Challenges and submissions\n";
$ch = id("INSERT INTO challenges (room_id,title,description,language,deadline,rubrics_json) VALUES (?,'C','d','Python','2030-01-01 00:00:00','[{\"id\":\"t\",\"criterion\":\"Tests\",\"max_points\":100,\"is_auto\":true}]')", [$room]);
$ch2 = id("INSERT INTO challenges (room_id,title,description,language,deadline) VALUES (?,'C2','d','Java','2030-01-01 00:00:00')", [$room2]);
refused('start must be before deadline', "INSERT INTO challenges (room_id,title,description,language,starts_at,deadline) VALUES (?,'C','d','Python','2030-02-01','2030-01-01')", [$room]);
refused('unsupported language', "INSERT INTO challenges (room_id,title,description,language,deadline) VALUES (?,'C','d','Ruby','2030-01-01')", [$room]);
refused('rubric must be a JSON array', "INSERT INTO challenges (room_id,title,description,language,deadline,rubrics_json) VALUES (?,'C','d','Python','2030-01-01','{}')", [$room]);
$tc = id("INSERT INTO test_cases (challenge_id,input,expected_output) VALUES (?,'1','1')", [$ch]);
$tcOther = id("INSERT INTO test_cases (challenge_id,input,expected_output) VALUES (?,'1','1')", [$ch2]);
refused('pending student cannot start an attempt', "INSERT INTO submissions (challenge_id,student_id,code) VALUES (?,?,'x')", [$ch, $stu2]);
refused('unenrolled student cannot submit to another class', "INSERT INTO submissions (challenge_id,student_id,code) VALUES (?,?,'x')", [$ch2, $stu]);
refused('professor cannot hold a submission', "INSERT INTO submissions (challenge_id,student_id,code) VALUES (?,?,'x')", [$ch, $prof]);
$sub = id("INSERT INTO submissions (challenge_id,student_id,code) VALUES (?,?,'draft')", [$ch, $stu]);
refused('one attempt per student per challenge', "INSERT INTO submissions (challenge_id,student_id,code) VALUES (?,?,'again')", [$ch, $stu]);
accepted('draft autosave allowed', "UPDATE submissions SET code='draft 2' WHERE submission_id=?", [$sub]);
accepted('test cases editable before submission', "UPDATE test_cases SET expected_output='2' WHERE test_case_id=?", [$tc]);
refused('draft cannot skip to graded', "UPDATE submissions SET status='graded', submitted_at=NOW() WHERE submission_id=?", [$sub]);
refused('submitted needs submitted_at', "UPDATE submissions SET status='submitted' WHERE submission_id=?", [$sub]);
refused('drafts cannot be reviewed', "INSERT INTO reviews (submission_id,reviewed_by) VALUES (?,?)", [$sub, $prof]);
accepted('submit', "UPDATE submissions SET status='submitted', submitted_at=NOW() WHERE submission_id=?", [$sub]);
refused('submitted code is final', "UPDATE submissions SET code='changed' WHERE submission_id=?", [$sub]);
refused('submitted cannot return to draft', "UPDATE submissions SET status='in_progress', submitted_at=NULL WHERE submission_id=?", [$sub]);
refused('test result from another challenge rejected', 'INSERT INTO test_results (submission_id,test_case_id,challenge_id,passed) VALUES (?,?,?,1)', [$sub, $tcOther, $ch]);
refused('test result with mismatched challenge id rejected', 'INSERT INTO test_results (submission_id,test_case_id,challenge_id,passed) VALUES (?,?,?,1)', [$sub, $tcOther, $ch2]);
accepted('test result for own challenge', 'INSERT INTO test_results (submission_id,test_case_id,challenge_id,passed) VALUES (?,?,?,1)', [$sub, $tc, $ch]);
refused('test cases locked after submission (update)', "UPDATE test_cases SET expected_output='3' WHERE test_case_id=?", [$tc]);
refused('test cases locked after submission (insert)', "INSERT INTO test_cases (challenge_id,input,expected_output) VALUES (?,'2','2')", [$ch]);
refused('test cases locked after submission (delete)', 'DELETE FROM test_cases WHERE test_case_id=?', [$tc]);
refused('language locked after submission', "UPDATE challenges SET language='Java' WHERE challenge_id=?", [$ch]);
refused('rubric criteria locked after submission', "UPDATE challenges SET rubrics_json='[{\"id\":\"c1\",\"max_points\":100,\"is_auto\":true}]' WHERE challenge_id=?", [$ch]);
accepted('rubric wording editable after submission', "UPDATE challenges SET rubrics_json='[{\"id\":\"t\",\"criterion\":\"Passing tests\",\"max_points\":100,\"is_auto\":true}]' WHERE challenge_id=?", [$ch]);
accepted('title still editable after submission', "UPDATE challenges SET title='C renamed' WHERE challenge_id=?", [$ch]);
refused('challenge cannot move classrooms', 'UPDATE challenges SET room_id=? WHERE challenge_id=?', [$room2, $ch]);
refused('score above 100 rejected', "UPDATE submissions SET status='graded', auto_score=101 WHERE submission_id=?", [$sub]);
accepted('grade', "UPDATE submissions SET status='graded', auto_score=40 WHERE submission_id=?", [$sub]);
refused('reviewed needs a final score', "UPDATE submissions SET status='reviewed' WHERE submission_id=?", [$sub]);
refused('other professor cannot review', 'INSERT INTO reviews (submission_id,reviewed_by,feedback) VALUES (?,?,?)', [$sub, $prof2, 'x']);
refused('admin cannot review', 'INSERT INTO reviews (submission_id,reviewed_by,feedback) VALUES (?,?,?)', [$sub, $admin, 'x']);
$rev = id('INSERT INTO reviews (submission_id,reviewed_by,feedback) VALUES (?,?,?)', [$sub, $prof, 'good']);
refused('review cannot be reassigned to another professor', 'UPDATE reviews SET reviewed_by=? WHERE review_id=?', [$prof2, $rev]);
accepted('finalize review', "UPDATE submissions SET status='reviewed', manual_score=50, final_score=90 WHERE submission_id=?", [$sub]);
refused('reviewed cannot go back to graded', "UPDATE submissions SET status='graded' WHERE submission_id=?", [$sub]);
refused('other professor cannot post in class', "INSERT INTO room_posts (room_id,author_id,body) VALUES (?,?,'hi')", [$room, $prof2]);
accepted('owner posts in class', "INSERT INTO room_posts (room_id,author_id,body) VALUES (?,?,'hi')", [$room, $prof]);

echo "Destructive deletion\n";
refused('challenge with submissions cannot be deleted', 'DELETE FROM challenges WHERE challenge_id=?', [$ch]);
refused('classroom with challenges cannot be deleted', 'DELETE FROM rooms WHERE room_id=?', [$room]);
refused('student with submissions cannot be deleted', 'DELETE FROM users WHERE user_id=?', [$stu]);
refused('professor with classrooms cannot be deleted', 'DELETE FROM users WHERE user_id=?', [$prof]);
refused('offering used by a classroom cannot be deleted', 'DELETE FROM section_offerings WHERE offering_id=?', [$off2]);
refused('submission with results/review cannot be deleted', 'DELETE FROM submissions WHERE submission_id=?', [$sub]);
refused('last active admin cannot be deleted', 'DELETE FROM users WHERE user_id=?', [$admin]);
accepted('archive classroom', 'UPDATE rooms SET is_archived=1, archived_at=NOW() WHERE room_id=?', [$room]);
$empty = id("INSERT INTO rooms (professor_id,offering_id,name,subject_code,join_code) VALUES (?,?,'E','CS9','ROOM0009')", [$prof2, $off2]);
accepted('empty classroom can be deleted', 'DELETE FROM rooms WHERE room_id=?', [$empty]);
accepted('challenge without submissions deletes with its test cases', 'DELETE FROM challenges WHERE challenge_id=?', [$ch2]);

echo "\n$pass passed, $fail failed\n";
exit($fail === 0 ? 0 : 1);
