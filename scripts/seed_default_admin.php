<?php
declare(strict_types=1);

require_once __DIR__ . '/../src/db.php';
require_once __DIR__ . '/../src/institutions.php';

$pdo = db();

// Check if an admin already exists
$stmt = $pdo->query('SELECT user_id, email, first_name, last_name FROM users WHERE is_admin = 1 LIMIT 1');
$admin = $stmt->fetch();

if ($admin) {
    exit(0); // never touch an existing administrator
}

// Seed default admin
$email = 'admin@wmsu.edu.ph';
$institutionId = resolve_institution_id($pdo, $email);
if ($institutionId === null) {
    fwrite(STDERR, "[WARN] No school is registered for wmsu.edu.ph. Create the first admin with: php scripts/seed_admin.php\n");
    exit(0);
}
$taken = $pdo->prepare('SELECT 1 FROM users WHERE email = ?');
$taken->execute([$email]);
if ($taken->fetchColumn()) {
    fwrite(STDERR, "[WARN] {$email} exists but is not an administrator; leaving it unchanged. Use: php scripts/seed_admin.php\n");
    exit(0);
}

$password = bin2hex(random_bytes(8)); // shown once below; change it in Settings
$hash = password_hash($password, PASSWORD_DEFAULT);

$insert = $pdo->prepare('
    INSERT INTO users (institution_id, first_name, middle_name, last_name, email, password_hash, role, is_admin, is_verified)
    VALUES (?, ?, NULL, ?, ?, ?, "professor", 1, 1)
');
$insert->execute([$institutionId, 'System', 'Admin', $email, $hash]);

echo json_encode([
    'status'   => 'created',
    'message'  => 'Admin user created successfully',
    'email'    => $email,
    'password' => $password,
    'role'     => 'professor (admin)',
], JSON_PRETTY_PRINT) . "\n";
