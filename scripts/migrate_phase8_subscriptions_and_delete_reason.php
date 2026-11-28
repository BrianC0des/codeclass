<?php
declare(strict_types=1);

require_once __DIR__ . '/../src/db.php';

$pdo = get_db();

echo "Running migration for subscriptions and room deletion reasons...\n";

// 1. Create subscriptions table
$pdo->exec("
CREATE TABLE IF NOT EXISTS subscriptions (
    id INT AUTO_INCREMENT PRIMARY KEY,
    institution_id INT NULL,
    institution_name VARCHAR(160) NOT NULL,
    domain VARCHAR(120) NOT NULL,
    plan_tier ENUM('department', 'college', 'institutional') NOT NULL DEFAULT 'college',
    billing_cycle ENUM('monthly', 'annual') NOT NULL DEFAULT 'annual',
    seats INT NOT NULL DEFAULT 1500,
    amount DECIMAL(10,2) NOT NULL DEFAULT 47990.00,
    currency VARCHAR(10) NOT NULL DEFAULT 'PHP',
    payment_method ENUM('card', 'ewallet', 'invoice') NOT NULL DEFAULT 'card',
    payment_provider VARCHAR(50) NOT NULL DEFAULT 'Visa',
    payment_reference VARCHAR(120) NOT NULL DEFAULT '•••• 4242',
    status ENUM('paid', 'pending', 'active') NOT NULL DEFAULT 'active',
    license_key VARCHAR(64) NOT NULL,
    receipt_no VARCHAR(40) NOT NULL,
    contact_name VARCHAR(120) NULL,
    contact_email VARCHAR(190) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;
");
echo "  ✓ Checked/created `subscriptions` table.\n";

// 2. Ensure delete_reason column in rooms (if exists)
$stmt = $pdo->prepare("SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'rooms' AND COLUMN_NAME = 'delete_reason'");
$stmt->execute();
if (!$stmt->fetchColumn()) {
    $pdo->exec("ALTER TABLE `rooms` ADD COLUMN `delete_reason` TEXT NULL");
    echo "  ✓ Added `delete_reason` column to `rooms`.\n";
} else {
    echo "  - Column `delete_reason` already exists in `rooms`.\n";
}

// 3. Ensure admin_audit_logs exists
$pdo->exec("
CREATE TABLE IF NOT EXISTS admin_audit_logs (
    log_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    admin_id INT UNSIGNED NOT NULL,
    action VARCHAR(80) NOT NULL,
    details TEXT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (log_id),
    KEY idx_audit_admin (admin_id)
) ENGINE=InnoDB;
");
echo "  ✓ Checked/created `admin_audit_logs` table.\n";

// 4. Seed sample past subscription records for existing institutions if empty
$subCount = (int)$pdo->query('SELECT COUNT(*) FROM subscriptions')->fetchColumn();
if ($subCount === 0) {
    echo "  + Seeding initial subscription records...\n";
    $insSub = $pdo->prepare("
        INSERT INTO subscriptions 
        (institution_id, institution_name, domain, plan_tier, billing_cycle, seats, amount, currency, payment_method, payment_provider, payment_reference, status, license_key, receipt_no, contact_name, contact_email)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ");
    $insSub->execute([
        1,
        'Metro State University',
        'msu.edu.ph',
        'institutional',
        'annual',
        10000,
        124790.00,
        'PHP',
        'invoice',
        'PO / Bank Transfer',
        'PO-2026-MSU-8921',
        'active',
        'CR-LIC-MSU-8831-9920-ABCD',
        'CR-INV-2026-001',
        'Dean of Computing',
        'dean@msu.edu.ph'
    ]);
    $insSub->execute([
        2,
        'Pacific Institute of Technology',
        'pit.edu.ph',
        'college',
        'annual',
        1500,
        47990.00,
        'PHP',
        'card',
        'Visa',
        '•••• 8821',
        'active',
        'CR-LIC-PIT-4412-1092-EFGH',
        'CR-INV-2026-002',
        'IT Department Chair',
        'chair@pit.edu.ph'
    ]);
    echo "  ✓ Seeded 2 default institution subscriptions.\n";
}

echo "Migration finished successfully.\n";
