<?php
/**
 * Remove the unused legacy subscriptions table.
 * Run: php scripts/migrate_phase12_remove_subscriptions.php [--dry-run]
 */
declare(strict_types=1);

require_once dirname(__DIR__) . '/src/db.php';
$pdo = db();
// Superseded by phase 13: never touch a database that is already at schema version 13.
if ((bool)$pdo->query("SHOW TABLES LIKE 'system_settings'")->fetchColumn()
    && $pdo->query("SELECT setting_value FROM system_settings WHERE setting_key = 'schema_version'")->fetchColumn() === '13') {
    echo "[OK] Schema version 13; " . basename(__FILE__) . " is not needed.\n";
    exit(0);
}
$dryRun = in_array('--dry-run', $argv, true);
$exists = (bool)$pdo->query("SHOW TABLES LIKE 'subscriptions'")->fetchColumn();
if (!$exists) {
    echo "[OK] subscriptions table is already absent.\n";
    exit(0);
}
$count = (int)$pdo->query('SELECT COUNT(*) FROM subscriptions')->fetchColumn();
echo "[INFO] Legacy subscriptions table contains {$count} row(s).\n";
if ($dryRun) {
    echo "[DRY RUN] Would drop the unused subscriptions table.\n";
    exit(0);
}
$pdo->exec('DROP TABLE subscriptions');
echo "[OK] Dropped unused subscriptions table.\n";
