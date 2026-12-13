<?php
/**
 * Phase 13: upgrade a schema-version-12 database (institutions, is_admin, free-text term/section
 * columns) to the final local academic model in db/schema.sql (schema version 13).
 *
 * Run:  php scripts/migrate_phase13_academic_model.php --dry-run            (read-only report)
 *       php scripts/migrate_phase13_academic_model.php --backup-confirmed   (apply)
 *
 * IRREVERSIBLE: drops the institutions table and users.institution_id/is_admin/program/year_level/section,
 * rooms.institution_id/program/school_year/semester/year_level/section/delete_reason and
 * challenges.target_section after copying what they mean into the new tables. MySQL DDL is not
 * transactional, so take a backup first (`./coderoom backup`); restore it to roll back.
 * Every step checks the current state first, so re-running after an interruption continues safely.
 */
declare(strict_types=1);

require_once dirname(__DIR__) . '/src/db.php';
require_once dirname(__DIR__) . '/src/rubrics.php';

$pdo = db();
$pdo->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);
$dryRun = in_array('--dry-run', $argv, true);
$schemaSql = (string)file_get_contents(dirname(__DIR__) . '/db/schema.sql');

function q(string $sql, array $args = []): PDOStatement
{
    global $pdo;
    $st = $pdo->prepare($sql);
    $st->execute($args);
    return $st;
}
function val(string $sql, array $args = []): mixed
{
    return q($sql, $args)->fetchColumn();
}
function has_table(string $t): bool
{
    return (bool)val('SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ?', [$t]);
}
function has_column(string $t, string $c): bool
{
    return (bool)val('SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ?', [$t, $c]);
}
function has_index(string $t, string $i): bool
{
    return (bool)val('SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = ? AND index_name = ?', [$t, $i]);
}
function has_check(string $name): bool
{
    return (bool)val("SELECT COUNT(*) FROM information_schema.table_constraints WHERE table_schema = DATABASE() AND constraint_type = 'CHECK' AND constraint_name = ?", [$name]);
}
function step(string $msg): void
{
    echo "[..] $msg\n";
}
function ddl(string $sql): void
{
    global $pdo;
    $pdo->exec($sql);
}
/** Drops every FK that uses $column (whatever MySQL named it) so the column can change. */
function drop_fks_on(string $t, string $c): void
{
    foreach (q('SELECT DISTINCT constraint_name FROM information_schema.key_column_usage
                WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ? AND referenced_table_name IS NOT NULL', [$t, $c])->fetchAll(PDO::FETCH_COLUMN) as $fk) {
        ddl("ALTER TABLE `$t` DROP FOREIGN KEY `$fk`");
    }
}
/** Makes FK $name on $t exactly ($cols) -> $ref($refCols) ON DELETE $onDelete. */
function ensure_fk(string $t, string $name, string $cols, string $ref, string $refCols, string $onDelete): void
{
    $cur = q('SELECT rc.delete_rule AS delete_rule, rc.referenced_table_name AS ref,
                     GROUP_CONCAT(k.column_name ORDER BY k.ordinal_position) AS cols
              FROM information_schema.referential_constraints rc
              JOIN information_schema.key_column_usage k ON k.constraint_schema = rc.constraint_schema
                   AND k.constraint_name = rc.constraint_name AND k.table_name = rc.table_name
              WHERE rc.constraint_schema = DATABASE() AND rc.table_name = ? AND rc.constraint_name = ?
              GROUP BY rc.delete_rule, rc.referenced_table_name', [$t, $name])->fetch();
    $want = str_replace(' ', '', $cols);
    if ($cur && $cur['delete_rule'] === $onDelete && $cur['ref'] === $ref && $cur['cols'] === $want) {
        return;
    }
    if ($cur) {
        ddl("ALTER TABLE `$t` DROP FOREIGN KEY `$name`");
    }
    $update = str_contains($cols, '_role') ? ' ON UPDATE RESTRICT' : '';
    ddl("ALTER TABLE `$t` ADD CONSTRAINT `$name` FOREIGN KEY ($cols) REFERENCES `$ref` ($refCols) ON DELETE $onDelete$update");
}
/** CREATE TABLE statement for $t, copied from db/schema.sql so the two never drift. */
function table_ddl(string $t): string
{
    global $schemaSql;
    if (!preg_match('/^CREATE TABLE ' . preg_quote($t, '/') . ' \(.*?^\) ENGINE=[^;]+;/ms', $schemaSql, $m)) {
        throw new RuntimeException("db/schema.sql has no CREATE TABLE $t");
    }
    return $m[0];
}
function year_of(?string ...$texts): ?int
{
    foreach ($texts as $t) {
        if ($t !== null && preg_match('/([1-5])/', $t, $m)) {
            return (int)$m[1];
        }
    }
    return null;
}

// ---------------------------------------------------------------------------------------------
if (!has_table('users')) {
    fwrite(STDERR, "[FAIL] No users table. Install db/schema.sql into an empty database instead.\n");
    exit(1);
}
$version = has_table('system_settings') ? (string)val("SELECT setting_value FROM system_settings WHERE setting_key = 'schema_version'") : '';
if ($version === '13' && !has_column('users', 'is_admin') && !has_table('institutions')) {
    echo "[OK] Schema is already at version 13.\n";
    exit(0);
}
$legacy = has_column('users', 'is_admin') || has_column('rooms', 'created_by');

// ---- Preflight (read-only) -------------------------------------------------------------------
echo "[INFO] Phase 13 preflight" . ($dryRun ? ' (dry run, nothing will change)' : '') . "\n";
$blockers = [];
$warnings = [];
if ($legacy) {
    $roleOf = has_column('rooms', 'created_by') ? 'created_by' : 'professor_id';
    $n = (int)val("SELECT COUNT(*) FROM rooms r JOIN users u ON u.user_id = r.$roleOf WHERE u.role <> 'professor' AND u.role <> 'admin'");
    $n && $blockers[] = "$n classroom(s) are owned by a non-professor account";
    $n = (int)val("SELECT COUNT(*) FROM enrollments e JOIN users u ON u.user_id = e.student_id WHERE u.role <> 'student'");
    $n && $blockers[] = "$n enrollment(s) belong to non-student accounts";
    $n = (int)val("SELECT COUNT(*) FROM submissions s JOIN users u ON u.user_id = s.student_id WHERE u.role <> 'student'");
    $n && $blockers[] = "$n submission(s) belong to non-student accounts";
    $n = (int)val('SELECT COUNT(*) FROM test_results tr JOIN submissions s ON s.submission_id = tr.submission_id
                   JOIN test_cases tc ON tc.test_case_id = tr.test_case_id WHERE tc.challenge_id <> s.challenge_id');
    $n && $blockers[] = "$n test result(s) point at a test case of another challenge";
    if (has_column('users', 'is_admin')) {
        $adminProfs = q('SELECT u.user_id, u.email FROM users u WHERE u.is_admin = 1 AND EXISTS (SELECT 1 FROM rooms r WHERE r.created_by = u.user_id)')->fetchAll();
        foreach ($adminProfs as $a) {
            $warnings[] = "{$a['email']} is an admin who owns classrooms: kept as a professor (admins may not access classrooms). Create a separate admin account if needed.";
        }
        $admins = (int)val('SELECT COUNT(*) FROM users u WHERE u.is_admin = 1 AND NOT EXISTS (SELECT 1 FROM rooms r WHERE r.created_by = u.user_id)');
        $admins === 0 && $warnings[] = 'No admin account will remain; scripts/seed_default_admin.php creates one on the next start.';
    }
    $n = (int)val("SELECT COUNT(*) FROM reviews rv JOIN submissions s ON s.submission_id = rv.submission_id JOIN challenges c ON c.challenge_id = s.challenge_id
                   JOIN rooms r ON r.room_id = c.room_id WHERE rv.reviewed_by <> r." . (has_column('rooms', 'created_by') ? 'created_by' : 'professor_id'));
    $n && $warnings[] = "$n existing review(s) were written by someone other than the classroom professor (kept as history)";
    if (has_table('institutions')) {
        $n = (int)val('SELECT COUNT(*) FROM institutions');
        $warnings[] = "$n institution row(s) will be dropped; accounts and classrooms stay, all in one local deployment";
    }
}
foreach ($warnings as $w) {
    echo "[WARN] $w\n";
}
if ($blockers) {
    foreach ($blockers as $b) {
        echo "[BLOCKED] $b\n";
    }
    echo "[FAIL] Fix the rows above (nothing was changed), then run again.\n";
    exit(1);
}
if ($dryRun) {
    echo "[DRY RUN] Would convert the schema to version 13. Take a backup first: ./coderoom backup\n";
    exit(0);
}
if (!in_array('--backup-confirmed', $argv, true)) {
    fwrite(STDERR, "[FAIL] Phase 13 drops legacy columns and tables. Run ./coderoom backup, then re-run with --backup-confirmed.\n");
    exit(2);
}

// ---- 1. users ---------------------------------------------------------------------------------
step('users: roles, first-login password flag, timestamps');
foreach (['trg_users_bd'] as $t) {
    ddl("DROP TRIGGER IF EXISTS `$t`");
}
if (has_check('chk_admin_is_professor')) {
    ddl('ALTER TABLE users DROP CHECK chk_admin_is_professor');
}
ddl("ALTER TABLE users MODIFY role VARCHAR(10) NOT NULL DEFAULT 'student'");
if (has_column('users', 'is_admin')) {
    q("UPDATE users u SET u.role = 'admin' WHERE u.is_admin = 1 AND NOT EXISTS (SELECT 1 FROM rooms r WHERE r." .
        (has_column('rooms', 'created_by') ? 'created_by' : 'professor_id') . ' = u.user_id)');
}
has_column('users', 'must_change_password') || ddl('ALTER TABLE users ADD COLUMN must_change_password TINYINT(1) NOT NULL DEFAULT 0 AFTER status');
has_column('users', 'created_at') || ddl('ALTER TABLE users ADD COLUMN created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP');
has_column('users', 'updated_at') || ddl('ALTER TABLE users ADD COLUMN updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP');
q("UPDATE users SET student_number = NULL WHERE role <> 'student' AND student_number IS NOT NULL");
has_check('chk_users_role') || ddl("ALTER TABLE users ADD CONSTRAINT chk_users_role CHECK (role IN ('admin','professor','student'))");
has_check('chk_users_student_number') || ddl("ALTER TABLE users ADD CONSTRAINT chk_users_student_number CHECK (student_number IS NULL OR role = 'student')");
has_index('users', 'uq_users_id_role') || ddl('ALTER TABLE users ADD UNIQUE KEY uq_users_id_role (user_id, role)');
has_index('users', 'idx_users_status') && ddl('ALTER TABLE users DROP INDEX idx_users_status');
has_index('users', 'idx_users_role_status') || ddl('ALTER TABLE users ADD KEY idx_users_role_status (role, status)');

// ---- 2. academic structure ----------------------------------------------------------------------
step('academic structure: programs, terms, sections, offerings, student records');
foreach (['programs', 'academic_terms', 'sections', 'section_offerings', 'student_academic_records'] as $t) {
    has_table($t) || ddl(table_ddl($t));
}
foreach (['trg_records_bi', 'trg_records_bu', 'trg_records_bd', 'trg_terms_bu'] as $t) {
    ddl("DROP TRIGGER IF EXISTS `$t`");
}

$program = static function (?string $code): int {
    $code = strtoupper(trim((string)$code));
    if ($code === '' || $code === 'ALL') {
        $code = 'GENERAL';
    }
    $code = mb_substr($code, 0, 20);
    q('INSERT IGNORE INTO programs (code, name) VALUES (?, ?)', [$code, $code === 'GENERAL' ? 'General (migrated classes without a program)' : $code]);
    return (int)val('SELECT program_id FROM programs WHERE code = ?', [$code]);
};
$validYear = static fn (string $sy): bool => (bool)preg_match('/^(\d{4})-(\d{4})$/', $sy, $m) && (int)$m[2] === (int)$m[1] + 1;
$term = static function (string $sy, string $sem) use ($validYear): ?int {
    if (!$validYear($sy) || !in_array($sem, ['1st Semester', '2nd Semester', 'Summer'], true)) {
        return null;
    }
    q('INSERT IGNORE INTO academic_terms (school_year, semester) VALUES (?, ?)', [$sy, $sem]);
    return (int)val('SELECT term_id FROM academic_terms WHERE school_year = ? AND semester = ?', [$sy, $sem]);
};
$section = static function (int $programId, ?string $yearText, ?string $sectionText, string $programCode) {
    $raw = trim((string)$sectionText);
    $name = trim((string)preg_replace('/^' . preg_quote($programCode, '/') . '\s*/i', '', $raw));
    if ($raw === '' || stripos($raw, 'all') === 0) {
        $name = 'ALL';
    }
    $year = year_of($yearText, $name) ?? 1;
    $name = mb_substr($name === '' ? 'ALL' : $name, 0, 20);
    q('INSERT IGNORE INTO sections (program_id, year_level, name) VALUES (?, ?, ?)', [$programId, $year, $name]);
    return (int)val('SELECT section_id FROM sections WHERE program_id = ? AND year_level = ? AND name = ?', [$programId, $year, $name]);
};
$offering = static function (int $sectionId, int $termId): int {
    q('INSERT IGNORE INTO section_offerings (section_id, term_id) VALUES (?, ?)', [$sectionId, $termId]);
    return (int)val('SELECT offering_id FROM section_offerings WHERE section_id = ? AND term_id = ?', [$sectionId, $termId]);
};

// Current term: the configured one (preferring the WMSU key when per-school keys exist), else the calendar.
$settings = q('SELECT setting_key, setting_value FROM system_settings')->fetchAll(PDO::FETCH_KEY_PAIR);
$suffix = '';
if (has_table('institutions')) {
    $wmsu = val("SELECT id FROM institutions WHERE domain = 'wmsu.edu.ph'");
    $suffix = $wmsu !== false && isset($settings["term_mode:$wmsu"]) ? ":$wmsu" : '';
}
$m = (int)date('n');
$y = (int)date('Y');
$autoSy = $m >= 8 ? "$y-" . ($y + 1) : ($y - 1) . "-$y";
$autoSem = $m >= 8 ? '1st Semester' : ($m <= 5 ? '2nd Semester' : 'Summer');
$manual = ($settings["term_mode$suffix"] ?? 'auto') === 'manual';
$currentTerm = $term($manual ? ($settings["school_year$suffix"] ?? $autoSy) : $autoSy, $manual ? ($settings["semester$suffix"] ?? $autoSem) : $autoSem)
    ?? $term($autoSy, $autoSem);
if (!(int)val('SELECT COUNT(*) FROM academic_terms WHERE is_current = 1')) {
    q('UPDATE academic_terms SET is_current = 1 WHERE term_id = ?', [$currentTerm]);
}
$currentTerm = (int)val('SELECT term_id FROM academic_terms WHERE is_current = 1');

// ---- 3. rooms -> classrooms targeting one offering ---------------------------------------------
step('classrooms: owner, section offering, archive time');
ddl('DROP TRIGGER IF EXISTS trg_rooms_bu');
ddl('DROP TRIGGER IF EXISTS trg_rooms_bd');
if (has_column('rooms', 'created_by')) {
    drop_fks_on('rooms', 'created_by');
    ddl('ALTER TABLE rooms RENAME COLUMN created_by TO professor_id');
}
has_column('rooms', 'offering_id') || ddl('ALTER TABLE rooms ADD COLUMN offering_id INT UNSIGNED NULL AFTER professor_id');
has_column('rooms', 'archived_at') || ddl('ALTER TABLE rooms ADD COLUMN archived_at DATETIME NULL AFTER is_archived');
has_column('rooms', 'created_at') || ddl('ALTER TABLE rooms ADD COLUMN created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP');
if (has_column('rooms', 'school_year')) {
    foreach (q('SELECT room_id, program, school_year, semester, year_level, section FROM rooms WHERE offering_id IS NULL')->fetchAll() as $r) {
        $pid = $program($r['program']);
        $code = (string)val('SELECT code FROM programs WHERE program_id = ?', [$pid]);
        $tid = $term((string)$r['school_year'], (string)$r['semester']) ?? $currentTerm;
        q('UPDATE rooms SET offering_id = ? WHERE room_id = ?', [$offering($section($pid, $r['year_level'], $r['section'], $code), $tid), $r['room_id']]);
    }
}
q('UPDATE rooms SET archived_at = NOW() WHERE is_archived = 1 AND archived_at IS NULL');
q('UPDATE rooms SET archived_at = NULL WHERE is_archived = 0');
q('UPDATE rooms SET subject_code = LEFT(name, 40) WHERE subject_code IS NULL OR subject_code = ""');
ddl('ALTER TABLE rooms MODIFY offering_id INT UNSIGNED NOT NULL, MODIFY subject_code VARCHAR(40) NOT NULL');
has_column('rooms', 'professor_role') || ddl("ALTER TABLE rooms ADD COLUMN professor_role VARCHAR(10) GENERATED ALWAYS AS ('professor') STORED NOT NULL AFTER professor_id");
has_index('rooms', 'idx_rooms_professor') || ddl('ALTER TABLE rooms ADD KEY idx_rooms_professor (professor_id)');
has_index('rooms', 'idx_rooms_created_by') && ddl('ALTER TABLE rooms DROP INDEX idx_rooms_created_by');
has_index('rooms', 'idx_rooms_offering') || ddl('ALTER TABLE rooms ADD KEY idx_rooms_offering (offering_id)');
ensure_fk('rooms', 'fk_rooms_professor', 'professor_id, professor_role', 'users', 'user_id, role', 'RESTRICT');
ensure_fk('rooms', 'fk_rooms_offering', 'offering_id', 'section_offerings', 'offering_id', 'RESTRICT');
has_check('chk_rooms_archived') || ddl('ALTER TABLE rooms ADD CONSTRAINT chk_rooms_archived CHECK ((is_archived = 0 AND archived_at IS NULL) OR (is_archived = 1 AND archived_at IS NOT NULL))');

// Student academic records for the current term, from the old profile fields.
if (has_column('users', 'section')) {
    foreach (q("SELECT user_id, program, year_level, section FROM users WHERE role = 'student' AND section IS NOT NULL AND section <> ''")->fetchAll() as $u) {
        $pid = $program($u['program']);
        $code = (string)val('SELECT code FROM programs WHERE program_id = ?', [$pid]);
        q('INSERT IGNORE INTO student_academic_records (student_id, offering_id, term_id) VALUES (?, ?, ?)',
            [$u['user_id'], $offering($section($pid, $u['year_level'], $u['section'], $code), $currentTerm), $currentTerm]);
    }
}

// ---- 4. enrollments ---------------------------------------------------------------------------
step('enrollments: status lifecycle (existing members become active)');
ddl('DROP TRIGGER IF EXISTS trg_enr_bu');
if (!has_column('enrollments', 'status')) {
    ddl("ALTER TABLE enrollments ADD COLUMN status ENUM('pending','active','rejected','removed') NOT NULL DEFAULT 'pending',
         ADD COLUMN requested_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, ADD COLUMN decided_at DATETIME NULL");
    q("UPDATE enrollments SET status = 'active', decided_at = NOW()");
}
has_column('enrollments', 'student_role') || ddl("ALTER TABLE enrollments ADD COLUMN student_role VARCHAR(10) GENERATED ALWAYS AS ('student') STORED NOT NULL AFTER student_id");
ensure_fk('enrollments', 'fk_enr_room', 'room_id', 'rooms', 'room_id', 'RESTRICT');
ensure_fk('enrollments', 'fk_enr_student', 'student_id, student_role', 'users', 'user_id, role', 'RESTRICT');
if (has_index('enrollments', 'idx_enrollments_student')) {
    $cols = (int)val("SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'enrollments' AND index_name = 'idx_enrollments_student'");
    $cols === 1 && ddl('ALTER TABLE enrollments DROP INDEX idx_enrollments_student, ADD KEY idx_enrollments_student (student_id, status)');
} else {
    ddl('ALTER TABLE enrollments ADD KEY idx_enrollments_student (student_id, status)');
}
has_check('chk_enr_decided') || ddl("ALTER TABLE enrollments ADD CONSTRAINT chk_enr_decided CHECK (status = 'pending' OR decided_at IS NOT NULL)");

// ---- 5. posts, challenges, test cases ---------------------------------------------------------
step('posts, challenges and test cases');
ddl('DROP TRIGGER IF EXISTS trg_post_bi');
ensure_fk('room_posts', 'fk_post_room', 'room_id', 'rooms', 'room_id', 'CASCADE');
ensure_fk('room_posts', 'fk_post_user', 'author_id', 'users', 'user_id', 'RESTRICT');
foreach (['trg_chal_bu', 'trg_tc_bi', 'trg_tc_bu', 'trg_tc_bd'] as $t) {
    ddl("DROP TRIGGER IF EXISTS `$t`");
}
has_column('challenges', 'target_section') && ddl('ALTER TABLE challenges DROP COLUMN target_section');
has_column('challenges', 'created_at') || ddl('ALTER TABLE challenges ADD COLUMN created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP');
$fixedWindows = q('UPDATE challenges SET starts_at = NULL WHERE starts_at IS NOT NULL AND starts_at >= deadline')->rowCount();
$fixedWindows && print("[WARN] Cleared starts_at on $fixedWindows challenge(s) whose start was not before the deadline\n");
q("UPDATE challenges SET rubrics_json = NULL WHERE rubrics_json IS NOT NULL AND JSON_TYPE(rubrics_json) <> 'ARRAY'");
has_check('chk_chal_window') || ddl('ALTER TABLE challenges ADD CONSTRAINT chk_chal_window CHECK (starts_at IS NULL OR starts_at < deadline)');
has_check('chk_chal_rubric') || ddl("ALTER TABLE challenges ADD CONSTRAINT chk_chal_rubric CHECK (rubrics_json IS NULL OR JSON_TYPE(rubrics_json) = 'ARRAY')");
ensure_fk('challenges', 'fk_chal_room', 'room_id', 'rooms', 'room_id', 'RESTRICT');
has_index('test_cases', 'uq_tc_id_challenge') || ddl('ALTER TABLE test_cases ADD UNIQUE KEY uq_tc_id_challenge (test_case_id, challenge_id)');
ensure_fk('test_cases', 'fk_tc_challenge', 'challenge_id', 'challenges', 'challenge_id', 'CASCADE');

// ---- 6. submissions and grading ---------------------------------------------------------------
step('submissions: lifecycle repair, automatic/manual score split');
ddl('DROP TRIGGER IF EXISTS trg_sub_bi');
ddl('DROP TRIGGER IF EXISTS trg_sub_bu');
has_column('submissions', 'auto_score') || ddl('ALTER TABLE submissions ADD COLUMN auto_score TINYINT UNSIGNED NULL AFTER status, ADD COLUMN manual_score TINYINT UNSIGNED NULL AFTER auto_score');
has_column('submissions', 'created_at') || ddl('ALTER TABLE submissions ADD COLUMN created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER compile_error,
    ADD COLUMN updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at');
$repairs = [
    'drafts with a score cleared' => "UPDATE submissions SET final_score = NULL, submitted_at = NULL WHERE status = 'in_progress' AND (final_score IS NOT NULL OR submitted_at IS NOT NULL)",
    'submitted work without a submit time stamped now' => "UPDATE submissions SET submitted_at = NOW() WHERE status <> 'in_progress' AND submitted_at IS NULL",
    'reviewed work without a final score moved back to graded' => "UPDATE submissions SET status = 'graded' WHERE status = 'reviewed' AND final_score IS NULL",
];
foreach ($repairs as $label => $sql) {
    ($n = q($sql)->rowCount()) && print("[WARN] $n submission(s): $label\n");
}
$rubrics = [];
foreach (q("SELECT s.submission_id, s.rubric_scores_json, c.challenge_id, c.rubrics_json FROM submissions s JOIN challenges c ON c.challenge_id = s.challenge_id
            WHERE s.status IN ('graded','reviewed') AND s.auto_score IS NULL AND s.rubric_scores_json IS NOT NULL")->fetchAll() as $s) {
    $rubric = $rubrics[$s['challenge_id']] ??= rubric_decode($s['rubrics_json']);
    $scores = json_decode((string)$s['rubric_scores_json'], true) ?: [];
    $auto = $manual = 0;
    foreach ($rubric as $c) {
        if (isset($scores[$c['id']])) {
            $c['is_auto'] ? $auto += (int)$scores[$c['id']] : $manual += (int)$scores[$c['id']];
        }
    }
    q('UPDATE submissions SET auto_score = ?, manual_score = ? WHERE submission_id = ?', [min(100, $auto), min(100, $manual), $s['submission_id']]);
}
has_column('submissions', 'student_role') || ddl("ALTER TABLE submissions ADD COLUMN student_role VARCHAR(10) GENERATED ALWAYS AS ('student') STORED NOT NULL AFTER student_id");
has_index('submissions', 'uq_sub_id_challenge') || ddl('ALTER TABLE submissions ADD UNIQUE KEY uq_sub_id_challenge (submission_id, challenge_id)');
if (has_check('chk_score_range')) {
    ddl('ALTER TABLE submissions DROP CHECK chk_score_range');
}
has_check('chk_sub_scores') || ddl('ALTER TABLE submissions ADD CONSTRAINT chk_sub_scores CHECK ((auto_score IS NULL OR auto_score <= 100) AND (manual_score IS NULL OR manual_score <= 100) AND (final_score IS NULL OR final_score <= 100))');
has_check('chk_sub_lifecycle') || ddl("ALTER TABLE submissions ADD CONSTRAINT chk_sub_lifecycle CHECK (
    (status = 'in_progress' AND submitted_at IS NULL AND final_score IS NULL)
    OR (status IN ('submitted','graded') AND submitted_at IS NOT NULL)
    OR (status = 'reviewed' AND submitted_at IS NOT NULL AND final_score IS NOT NULL))");
ensure_fk('submissions', 'fk_sub_challenge', 'challenge_id', 'challenges', 'challenge_id', 'RESTRICT');
ensure_fk('submissions', 'fk_sub_student', 'student_id, student_role', 'users', 'user_id, role', 'RESTRICT');
ensure_fk('activity_logs', 'fk_log_sub', 'submission_id', 'submissions', 'submission_id', 'RESTRICT');

if (!has_column('test_results', 'challenge_id')) {
    ddl('ALTER TABLE test_results ADD COLUMN challenge_id INT UNSIGNED NULL AFTER test_case_id');
}
q('UPDATE test_results tr JOIN submissions s ON s.submission_id = tr.submission_id SET tr.challenge_id = s.challenge_id WHERE tr.challenge_id IS NULL');
ddl('ALTER TABLE test_results MODIFY challenge_id INT UNSIGNED NOT NULL');
has_index('test_results', 'idx_res_sub') || ddl('ALTER TABLE test_results ADD KEY idx_res_sub (submission_id, challenge_id)');
drop_fks_on('test_results', 'test_case_id');
if (has_index('test_results', 'idx_res_tc')) {
    $cols = (int)val("SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'test_results' AND index_name = 'idx_res_tc'");
    $cols === 1 && ddl('ALTER TABLE test_results DROP INDEX idx_res_tc, ADD KEY idx_res_tc (test_case_id, challenge_id)');
} else {
    ddl('ALTER TABLE test_results ADD KEY idx_res_tc (test_case_id, challenge_id)');
}
ensure_fk('test_results', 'fk_res_sub', 'submission_id, challenge_id', 'submissions', 'submission_id, challenge_id', 'RESTRICT');
ensure_fk('test_results', 'fk_res_tc', 'test_case_id, challenge_id', 'test_cases', 'test_case_id, challenge_id', 'RESTRICT');

step('reviews');
ddl('DROP TRIGGER IF EXISTS trg_rev_bi');
ddl('DROP TRIGGER IF EXISTS trg_rev_bu');
has_column('reviews', 'reviewed_at') || ddl('ALTER TABLE reviews ADD COLUMN reviewed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP');
ensure_fk('reviews', 'fk_rev_sub', 'submission_id', 'submissions', 'submission_id', 'RESTRICT');
ensure_fk('reviews', 'fk_rev_user', 'reviewed_by', 'users', 'user_id', 'RESTRICT');

// ---- 7. drop the legacy multi-school model ---------------------------------------------------------
step('removing institutions and legacy free-text columns');
foreach (['users' => ['institution_id', 'is_admin', 'program', 'year_level', 'section'],
          'rooms' => ['institution_id', 'program', 'school_year', 'semester', 'year_level', 'section', 'delete_reason']] as $t => $cols) {
    foreach ($cols as $c) {
        if (has_column($t, $c)) {
            drop_fks_on($t, $c);
            foreach (q('SELECT DISTINCT index_name FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ? AND index_name <> "PRIMARY"', [$t, $c])->fetchAll(PDO::FETCH_COLUMN) as $idx) {
                ddl("ALTER TABLE `$t` DROP INDEX `$idx`");
            }
            ddl("ALTER TABLE `$t` DROP COLUMN `$c`");
        }
    }
}
has_table('institutions') && ddl('DROP TABLE institutions');
ddl('ALTER TABLE room_posts MODIFY created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP');
ddl('ALTER TABLE admin_audit_logs MODIFY created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP');
ddl('ALTER TABLE system_settings MODIFY updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP');
q("DELETE FROM system_settings WHERE setting_key REGEXP '^(term_mode|school_year|semester)(:[0-9]+)?$'");

// ---- 8. triggers, copied from db/schema.sql ------------------------------------------------------
step('integrity triggers');
preg_match_all('/^CREATE TRIGGER (\w+) .*?^END;/ms', $schemaSql, $mm, PREG_SET_ORDER);
foreach ($mm as $t) {
    ddl("DROP TRIGGER IF EXISTS `{$t[1]}`");
    ddl(rtrim($t[0], ';'));
}
q("INSERT INTO system_settings (setting_key, setting_value) VALUES ('schema_version', '13') ON DUPLICATE KEY UPDATE setting_value = '13'");
echo '[OK] Phase 13 complete: ' . count($mm) . " triggers installed, schema version 13.\n";
