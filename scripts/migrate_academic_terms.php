<?php
declare(strict_types=1);

require_once __DIR__ . '/../src/db.php';

$pdo = db();

echo "1. Creating system_settings table...\n";
$pdo->exec("
CREATE TABLE IF NOT EXISTS system_settings (
  setting_key   VARCHAR(50) NOT NULL PRIMARY KEY,
  setting_value VARCHAR(255) NOT NULL,
  updated_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;
");

// Determine current default auto term based on current date (Nov 2026)
$month = (int)date('n');
$year = (int)date('Y');
if ($month >= 8) {
    $defaultSY = $year . '-' . ($year + 1);
    $defaultSem = '1st Semester';
} elseif ($month <= 5) {
    $defaultSY = ($year - 1) . '-' . $year;
    $defaultSem = '2nd Semester';
} else {
    $defaultSY = ($year - 1) . '-' . $year;
    $defaultSem = 'Summer';
}

$pdo->exec("
INSERT IGNORE INTO system_settings (setting_key, setting_value) VALUES
  ('school_year', '{$defaultSY}'),
  ('semester', '{$defaultSem}'),
  ('term_mode', 'auto');
");

echo "2. Enhancing rooms table with academic terms, year level, and section...\n";
function addColumnIfNotExists(PDO $pdo, string $table, string $column, string $def): void {
    $stmt = $pdo->query("SHOW COLUMNS FROM `{$table}` LIKE '{$column}'");
    if (!$stmt->fetch()) {
        $pdo->exec("ALTER TABLE `{$table}` ADD COLUMN `{$column}` {$def}");
        echo "  - Added {$column} to {$table}\n";
    } else {
        echo "  - {$column} already exists in {$table}\n";
    }
}

addColumnIfNotExists($pdo, 'rooms', 'school_year', "VARCHAR(12) NOT NULL DEFAULT '2026-2027'");
addColumnIfNotExists($pdo, 'rooms', 'semester', "ENUM('1st Semester','2nd Semester','Summer') NOT NULL DEFAULT '1st Semester'");
addColumnIfNotExists($pdo, 'rooms', 'year_level', "ENUM('1st Year','2nd Year','3rd Year','4th Year') NOT NULL DEFAULT '2nd Year'");
addColumnIfNotExists($pdo, 'rooms', 'section', "VARCHAR(30) NOT NULL DEFAULT 'BSCS 2B'");

echo "3. Enhancing users table with student details...\n";
addColumnIfNotExists($pdo, 'users', 'student_number', "VARCHAR(30) NULL");
addColumnIfNotExists($pdo, 'users', 'year_level', "ENUM('1st Year','2nd Year','3rd Year','4th Year') NULL DEFAULT '2nd Year'");
addColumnIfNotExists($pdo, 'users', 'section', "VARCHAR(30) NULL DEFAULT 'BSCS 2B'");

echo "Migration completed successfully!\n";
