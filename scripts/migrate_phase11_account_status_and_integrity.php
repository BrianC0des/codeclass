<?php
/**
 * Phase 11: persisted account status, admin audit targets, and tenant FK reconciliation.
 * Safe to re-run. Pass --dry-run to validate and report without changing the database.
 */
declare(strict_types=1);

require_once __DIR__ . '/../src/db.php';

$pdo = db();
// Superseded by phase 13: never touch a database that is already at schema version 13.
if ((bool)$pdo->query("SHOW TABLES LIKE 'system_settings'")->fetchColumn()
    && $pdo->query("SELECT setting_value FROM system_settings WHERE setting_key = 'schema_version'")->fetchColumn() === '13') {
    echo "[OK] Schema version 13; " . basename(__FILE__) . " is not needed.\n";
    exit(0);
}
$dryRun = in_array('--dry-run', $argv, true);

function phase11_column_exists(PDO $pdo, string $table, string $column): bool
{
    $stmt = $pdo->prepare('SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?');
    $stmt->execute([$table, $column]);
    return (bool)$stmt->fetchColumn();
}

function phase11_column_type(PDO $pdo, string $table, string $column): ?string
{
    $stmt = $pdo->prepare('SELECT COLUMN_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?');
    $stmt->execute([$table, $column]);
    $type = $stmt->fetchColumn();
    return $type === false ? null : (string)$type;
}

function phase11_index_exists(PDO $pdo, string $table, string $index): bool
{
    $stmt = $pdo->prepare('SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?');
    $stmt->execute([$table, $index]);
    return (bool)$stmt->fetchColumn();
}

function phase11_fk_exists(PDO $pdo, string $table, string $column, string $referencedTable): bool
{
    $stmt = $pdo->prepare('SELECT 1 FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ? AND REFERENCED_TABLE_NAME = ?');
    $stmt->execute([$table, $column, $referencedTable]);
    return (bool)$stmt->fetchColumn();
}

function phase11_apply(PDO $pdo, bool $dryRun, string $description, string $sql): void
{
    echo ($dryRun ? '[DRY] ' : '[APPLY] ') . $description . PHP_EOL;
    if (!$dryRun) {
        $pdo->exec($sql);
    }
}

try {
    if (!phase11_column_exists($pdo, 'users', 'status')) {
        phase11_apply($pdo, $dryRun, 'Add users.status (active/inactive, default active)',
            "ALTER TABLE users ADD COLUMN status ENUM('active','inactive') NOT NULL DEFAULT 'active' AFTER is_verified");
    } else {
        echo "[SKIP] users.status already exists" . PHP_EOL;
    }

    if (!phase11_index_exists($pdo, 'users', 'idx_users_status')) {
        phase11_apply($pdo, $dryRun, 'Add users status index',
            'ALTER TABLE users ADD INDEX idx_users_status (status)');
    } else {
        echo "[SKIP] idx_users_status already exists" . PHP_EOL;
    }

    if (!phase11_column_exists($pdo, 'admin_audit_logs', 'target_user_id')) {
        phase11_apply($pdo, $dryRun, 'Add admin_audit_logs.target_user_id',
            'ALTER TABLE admin_audit_logs ADD COLUMN target_user_id INT UNSIGNED NULL AFTER admin_id');
    } else {
        echo "[SKIP] admin_audit_logs.target_user_id already exists" . PHP_EOL;
    }

    if (!phase11_index_exists($pdo, 'admin_audit_logs', 'idx_audit_target_user')) {
        phase11_apply($pdo, $dryRun, 'Add admin audit target index',
            'ALTER TABLE admin_audit_logs ADD INDEX idx_audit_target_user (target_user_id)');
    } else {
        echo "[SKIP] idx_audit_target_user already exists" . PHP_EOL;
    }

    $orphanUsers = (int)$pdo->query('SELECT COUNT(*) FROM users u LEFT JOIN institutions i ON i.id = u.institution_id WHERE i.id IS NULL')->fetchColumn();
    $orphanRooms = (int)$pdo->query('SELECT COUNT(*) FROM rooms r LEFT JOIN institutions i ON i.id = r.institution_id WHERE i.id IS NULL')->fetchColumn();
    if ($orphanUsers > 0 || $orphanRooms > 0) {
        throw new RuntimeException("Cannot add tenant foreign keys: {$orphanUsers} users and {$orphanRooms} rooms reference missing institutions. Repair these records first.");
    }

    $difficultyType = phase11_column_type($pdo, 'challenges', 'difficulty');
    if ($difficultyType !== "enum('Easy','Medium','Hard')") {
        $invalidDifficulty = (int)$pdo->query("SELECT COUNT(*) FROM challenges WHERE difficulty NOT IN ('Easy','Medium','Hard') OR difficulty IS NULL")->fetchColumn();
        if ($invalidDifficulty > 0) {
            throw new RuntimeException("Cannot constrain challenges.difficulty: {$invalidDifficulty} rows contain unsupported values. Normalize them first.");
        }
        phase11_apply($pdo, $dryRun, 'Constrain challenges.difficulty to Easy, Medium, or Hard',
            "ALTER TABLE challenges MODIFY difficulty ENUM('Easy','Medium','Hard') NOT NULL DEFAULT 'Medium'");
    } else {
        echo "[SKIP] challenges.difficulty already uses the expected enum" . PHP_EOL;
    }

    if (!phase11_index_exists($pdo, 'users', 'idx_users_institution')) {
        phase11_apply($pdo, $dryRun, 'Add users institution index',
            'ALTER TABLE users ADD INDEX idx_users_institution (institution_id)');
    }
    if (!phase11_fk_exists($pdo, 'users', 'institution_id', 'institutions')) {
        phase11_apply($pdo, $dryRun, 'Add users.institution_id foreign key',
            'ALTER TABLE users ADD CONSTRAINT fk_users_inst FOREIGN KEY (institution_id) REFERENCES institutions (id) ON DELETE RESTRICT');
    } else {
        echo "[SKIP] users.institution_id foreign key already exists" . PHP_EOL;
    }

    if (!phase11_index_exists($pdo, 'rooms', 'idx_rooms_institution')) {
        phase11_apply($pdo, $dryRun, 'Add rooms institution index',
            'ALTER TABLE rooms ADD INDEX idx_rooms_institution (institution_id)');
    }
    if (!phase11_fk_exists($pdo, 'rooms', 'institution_id', 'institutions')) {
        phase11_apply($pdo, $dryRun, 'Add rooms.institution_id foreign key',
            'ALTER TABLE rooms ADD CONSTRAINT fk_rooms_inst FOREIGN KEY (institution_id) REFERENCES institutions (id) ON DELETE RESTRICT');
    } else {
        echo "[SKIP] rooms.institution_id foreign key already exists" . PHP_EOL;
    }

    echo $dryRun ? "Dry run complete; no database changes made." . PHP_EOL : "Phase 11 migration complete." . PHP_EOL;
} catch (Throwable $e) {
    fwrite(STDERR, '[FAIL] ' . $e->getMessage() . PHP_EOL);
    exit(1);
}
