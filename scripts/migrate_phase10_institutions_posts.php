<?php
/**
 * Phase 10: repair split tenants, add class announcements/comments and stored compile errors.
 * Idempotent. Pass --dry-run to only report what would move.
 */
declare(strict_types=1);

require_once __DIR__ . '/../src/db.php';
require_once __DIR__ . '/../src/institutions.php';

$dry = in_array('--dry-run', $argv, true);
$pdo = db();

if (!$dry) {
    $q = $pdo->query("SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'submissions' AND COLUMN_NAME = 'compile_error'");
    if (!$q->fetchColumn()) {
        $pdo->exec('ALTER TABLE submissions ADD COLUMN compile_error TEXT NULL AFTER rubric_scores_json');
    }
    $pdo->exec('
        CREATE TABLE IF NOT EXISTS room_posts (
          post_id    INT UNSIGNED NOT NULL AUTO_INCREMENT,
          room_id    INT UNSIGNED NOT NULL,
          author_id  INT UNSIGNED NOT NULL,
          body       TEXT NOT NULL,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (post_id),
          KEY idx_posts_room (room_id, post_id),
          CONSTRAINT fk_post_room FOREIGN KEY (room_id) REFERENCES rooms (room_id) ON DELETE CASCADE,
          CONSTRAINT fk_post_user FOREIGN KEY (author_id) REFERENCES users (user_id) ON DELETE CASCADE
        ) ENGINE=InnoDB');
    $pdo->exec('
        CREATE TABLE IF NOT EXISTS room_post_comments (
          comment_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
          post_id    INT UNSIGNED NOT NULL,
          author_id  INT UNSIGNED NOT NULL,
          body       VARCHAR(1000) NOT NULL,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (comment_id),
          KEY idx_post_comments (post_id, comment_id),
          CONSTRAINT fk_comment_post FOREIGN KEY (post_id) REFERENCES room_posts (post_id) ON DELETE CASCADE,
          CONSTRAINT fk_comment_user FOREIGN KEY (author_id) REFERENCES users (user_id) ON DELETE CASCADE
        ) ENGINE=InnoDB');
    // A default of 1 silently files new rows under whichever school was inserted first.
    $pdo->exec('ALTER TABLE users ALTER COLUMN institution_id DROP DEFAULT');
    $pdo->exec('ALTER TABLE rooms ALTER COLUMN institution_id DROP DEFAULT');
}

// Users belong to the school that owns their email domain.
$setUser = $pdo->prepare('UPDATE users SET institution_id = ? WHERE user_id = ?');
$movedUsers = 0;
foreach ($pdo->query('SELECT user_id, email, institution_id FROM users')->fetchAll() as $u) {
    $want = resolve_institution_id($pdo, $u['email']);
    if ($want !== null && $want !== (int)$u['institution_id']) {
        $movedUsers++;
        if (!$dry) {
            $setUser->execute([$want, $u['user_id']]);
        }
    }
}

// Rooms belong to the school of the professor who created them.
$mismatch = 'rooms r JOIN users u ON u.user_id = r.created_by';
$movedRooms = $dry
    ? (int)$pdo->query("SELECT COUNT(*) FROM $mismatch WHERE r.institution_id <> u.institution_id")->fetchColumn()
    : $pdo->exec("UPDATE $mismatch SET r.institution_id = u.institution_id WHERE r.institution_id <> u.institution_id");

printf("%s Accounts moved to the right school: %d, rooms: %d\n", $dry ? '[DRY]' : '[OK]', $movedUsers, $movedRooms);
