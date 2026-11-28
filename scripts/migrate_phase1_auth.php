<?php
declare(strict_types=1);

require_once __DIR__ . '/../src/db.php';

$pdo = db();

$colsStmt = $pdo->query('SHOW COLUMNS FROM users');
$existingCols = $colsStmt->fetchAll(PDO::FETCH_COLUMN);

$alterations = [
    'is_verified'           => 'ADD COLUMN is_verified TINYINT(1) NOT NULL DEFAULT 0',
    'otp_code'              => 'ADD COLUMN otp_code VARCHAR(255) NULL',
    'otp_purpose'           => "ADD COLUMN otp_purpose ENUM('verify_email','reset_password') NULL",
    'otp_expires_at'        => 'ADD COLUMN otp_expires_at DATETIME NULL',
    'failed_login_attempts' => 'ADD COLUMN failed_login_attempts TINYINT UNSIGNED NOT NULL DEFAULT 0',
    'locked_until'          => 'ADD COLUMN locked_until DATETIME NULL',
];

foreach ($alterations as $col => $sql) {
    if (!in_array($col, $existingCols, true)) {
        $pdo->exec("ALTER TABLE users {$sql}");
        echo "Added column: {$col}\n";
    }
}

// Ensure UNIQUE index on student_number
$idxStmt = $pdo->query("SHOW INDEX FROM users WHERE Key_name = 'uq_users_student_number'");
if (!$idxStmt->fetch()) {
    // Normalize empty strings to NULL before adding unique index
    $pdo->exec("UPDATE users SET student_number = NULL WHERE student_number = ''");
    $pdo->exec('ALTER TABLE users ADD UNIQUE KEY uq_users_student_number (student_number)');
    echo "Added unique index: uq_users_student_number\n";
}

// Mark existing seeded accounts as verified so demo accounts continue working
$pdo->exec('UPDATE users SET is_verified = 1 WHERE otp_code IS NULL');
echo "Migration complete.\n";
