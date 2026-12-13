<?php
/**
 * Read-only health check of the real database. Prints ids and counts, never emails, hashes or codes.
 * Run: php tests/db_review.php
 */
declare(strict_types=1);

require __DIR__ . '/../src/db.php';

$pdo = db();
$pdo->exec('SET SESSION TRANSACTION READ ONLY');
$pdo->beginTransaction();
$one = static fn (string $sql) => (int)$pdo->query($sql)->fetchColumn();
$version = $pdo->query("SELECT setting_value FROM system_settings WHERE setting_key = 'schema_version'")->fetchColumn();
echo 'schema version: ', $version === false ? 'unknown' : $version, "\n";
if ($version !== '13') {
    echo "This check is for schema version 13. Run: php scripts/migrate_phase13_academic_model.php --dry-run\n";
    $pdo->rollBack();
    exit(0);
}

foreach (['users', 'programs', 'academic_terms', 'sections', 'section_offerings', 'student_academic_records', 'rooms', 'enrollments', 'challenges', 'submissions', 'reviews'] as $t) {
    echo str_pad($t, 26), $one("SELECT COUNT(*) FROM $t"), "\n";
}
$weak = [];
$common = ['password123', 'password', 'admin123', '12345678', 'qwerty123'];
foreach ($pdo->query('SELECT user_id, role, password_hash FROM users ORDER BY user_id') as $u) {
    foreach ($common as $guess) {
        if (password_verify($guess, $u['password_hash'])) {
            $weak[] = "#{$u['user_id']} ({$u['role']})";
            break;
        }
    }
}
echo 'accounts with a common password: ', $weak ? implode(', ', $weak) : 'none', "\n";
echo 'accounts that must change their password: ', $one('SELECT COUNT(*) FROM users WHERE must_change_password = 1'), "\n";
echo 'active administrators: ', $one("SELECT COUNT(*) FROM users WHERE role = 'admin' AND status = 'active'"), "\n";
echo 'current terms (should be 1): ', $one('SELECT COUNT(*) FROM academic_terms WHERE is_current = 1'), "\n";
echo 'students without a section this term: ', $one("SELECT COUNT(*) FROM users u WHERE u.role = 'student' AND NOT EXISTS (
    SELECT 1 FROM student_academic_records r JOIN academic_terms t ON t.term_id = r.term_id AND t.is_current = 1 WHERE r.student_id = u.user_id)"), "\n";
echo 'pending join requests: ', $one("SELECT COUNT(*) FROM enrollments WHERE status = 'pending'"), "\n";
echo 'submissions in progress / submitted / graded / reviewed: ', implode(' / ', array_map(
    static fn (string $s) => $one("SELECT COUNT(*) FROM submissions WHERE status = '$s'"), ['in_progress', 'submitted', 'graded', 'reviewed'])), "\n";
echo 'duplicate names: ', $one('SELECT COUNT(*) FROM (SELECT 1 FROM users GROUP BY first_name, last_name HAVING COUNT(*) > 1) d'), "\n";
$pdo->rollBack();
