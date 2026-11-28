<?php
/**
 * Phase 9 Migration: Live Lab Proctoring — Section-Targeted Challenges & Scheduled Unlocks
 *
 * Adds:
 *  - challenges.target_section VARCHAR(80) NOT NULL DEFAULT 'ALL'
 *  - challenges.starts_at      DATETIME NULL
 */
declare(strict_types=1);

require_once __DIR__ . '/../config.php';
require_once __DIR__ . '/../src/db.php';

$pdo = db();

echo "Running Phase 9 migration: Live Monitor & Sections\n";
echo str_repeat('-', 60) . "\n";

function ensure_column(PDO $pdo, string $table, string $column, string $colDef): void {
    $stmt = $pdo->prepare("
        SELECT 1 
        FROM INFORMATION_SCHEMA.COLUMNS 
        WHERE TABLE_SCHEMA = DATABASE() 
          AND TABLE_NAME = ? 
          AND COLUMN_NAME = ?
    ");
    $stmt->execute([$table, $column]);
    if (!$stmt->fetchColumn()) {
        $pdo->exec("ALTER TABLE `{$table}` ADD COLUMN `{$column}` {$colDef}");
        echo "[OK]   Added `{$table}`.`{$column}`\n";
    } else {
        echo "[SKIP] `{$table}`.`{$column}` already exists\n";
    }
}

try {
    ensure_column($pdo, 'challenges', 'target_section', "VARCHAR(80) NOT NULL DEFAULT 'ALL'");
    ensure_column($pdo, 'challenges', 'starts_at', "DATETIME NULL");
    echo str_repeat('-', 60) . "\n";
    echo "Migration complete.\n";
    exit(0);
} catch (Throwable $e) {
    echo "[FAIL] " . $e->getMessage() . "\n";
    echo str_repeat('-', 60) . "\n";
    echo "Migration finished with errors.\n";
    exit(1);
}
