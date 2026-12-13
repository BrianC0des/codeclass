<?php
/**
 * Read-only health check of the real database. Prints ids and counts, never emails, hashes or codes.
 * Run: php tests/db_review.php
 */
declare(strict_types=1);

require __DIR__ . '/../src/db.php';
require __DIR__ . '/../src/institutions.php';

$pdo = db();
$pdo->exec('SET SESSION TRANSACTION READ ONLY');
$pdo->beginTransaction();
$one = static fn (string $sql) => (int)$pdo->query($sql)->fetchColumn();

foreach (['institutions', 'users', 'rooms', 'enrollments', 'challenges', 'submissions', 'reviews'] as $t) {
    echo str_pad($t, 14), $one("SELECT COUNT(*) FROM $t"), "\n";
}
$wrong = [];
$weak = [];
$common = ['password123', 'password', 'admin123', '12345678', 'qwerty123'];
foreach ($pdo->query('SELECT u.user_id, u.email, u.role, u.is_admin, u.password_hash, u.institution_id, u.is_verified FROM users u ORDER BY user_id') as $u) {
    $want = resolve_institution_id($pdo, $u['email']);
    if ($want === null || $want !== (int)$u['institution_id']) {
        $wrong[] = (int)$u['user_id'];
    }
    foreach ($common as $guess) {
        if (password_verify($guess, $u['password_hash'])) {
            $weak[] = "#{$u['user_id']} ({$u['role']}" . ($u['is_admin'] ? ', admin' : '') . ')';
            break;
        }
    }
    if ((int)$u['user_id'] === 8 || (int)$u['user_id'] === 9) {
        $id = (int)$u['user_id'];
        echo "user #$id: {$u['role']}, verified={$u['is_verified']}, rooms owned=", $one("SELECT COUNT(*) FROM rooms WHERE created_by = $id"),
            ', classes joined=', $one("SELECT COUNT(*) FROM enrollments WHERE student_id = $id"),
            ', submissions=', $one("SELECT COUNT(*) FROM submissions WHERE student_id = $id"), "\n";
    }
}
echo 'accounts whose school does not match their email: ', $wrong ? implode(', ', $wrong) : 'none', "\n";
echo 'accounts with a common password: ', $weak ? implode(', ', $weak) : 'none', "\n";
echo 'rooms in a different school from their professor: ', $one('SELECT COUNT(*) FROM rooms r JOIN users u ON u.user_id = r.created_by WHERE r.institution_id <> u.institution_id'), "\n";
echo 'rooms owned by a non-professor: ', $one('SELECT COUNT(*) FROM rooms r JOIN users u ON u.user_id = r.created_by WHERE u.role <> "professor"'), "\n";
echo 'enrollments across schools: ', $one('SELECT COUNT(*) FROM enrollments e JOIN rooms r ON r.room_id = e.room_id JOIN users u ON u.user_id = e.student_id WHERE r.institution_id <> u.institution_id'), "\n";
echo 'duplicate names: ', $one('SELECT COUNT(*) FROM (SELECT 1 FROM users GROUP BY first_name, last_name HAVING COUNT(*) > 1) d'), "\n";
echo 'administrators: ', $one('SELECT COUNT(*) FROM users WHERE is_admin = 1'), "\n";
echo 'schools with an administrator: ', $one('SELECT COUNT(DISTINCT institution_id) FROM users WHERE is_admin = 1'), "\n";
$pdo->rollBack();
