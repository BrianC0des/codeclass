<?php
declare(strict_types=1);

require_once __DIR__ . '/../src/db.php';

$pdo = db();

// Check if an admin already exists
$stmt = $pdo->query("SELECT user_id, email, first_name, last_name FROM users WHERE role = 'admin' LIMIT 1");
$admin = $stmt->fetch();

if ($admin) {
    exit(0); // never touch an existing administrator
}

// Seed default admin
$email = 'admin@wmsu.edu.ph';
$taken = $pdo->prepare('SELECT 1 FROM users WHERE email = ?');
$taken->execute([$email]);
if ($taken->fetchColumn()) {
    fwrite(STDERR, "[WARN] {$email} exists but is not an administrator; leaving it unchanged. Use: php scripts/seed_admin.php\n");
    exit(0);
}

$password = bin2hex(random_bytes(8)); // shown once below; must be changed at first sign-in
$hash = password_hash($password, PASSWORD_DEFAULT);

$insert = $pdo->prepare('
    INSERT INTO users (first_name, middle_name, last_name, email, password_hash, role, is_verified, must_change_password)
    VALUES (?, NULL, ?, ?, ?, "admin", 1, 1)
');
$insert->execute(['System', 'Admin', $email, $hash]);

echo json_encode([
    'status'   => 'created',
    'message'  => 'Admin user created successfully',
    'email'    => $email,
    'password' => $password,
    'role'     => 'admin',
], JSON_PRETTY_PRINT) . "\n";
