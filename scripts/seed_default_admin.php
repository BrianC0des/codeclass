<?php
declare(strict_types=1);

require_once __DIR__ . '/../src/db.php';

$pdo = db();

// Check if an admin already exists
$stmt = $pdo->query('SELECT user_id, email, first_name, last_name FROM users WHERE is_admin = 1 LIMIT 1');
$admin = $stmt->fetch();

if ($admin) {
    echo json_encode([
        'status'  => 'exists',
        'message' => 'Admin already exists',
        'email'   => $admin['email'],
        'name'    => $admin['first_name'] . ' ' . $admin['last_name'],
    ], JSON_PRETTY_PRINT) . "\n";
    exit(0);
}

// Seed default admin
$email = 'admin@wmsu.edu.ph';
$password = bin2hex(random_bytes(8)); // shown once below; change it in Settings
$hash = password_hash($password, PASSWORD_DEFAULT);

$insert = $pdo->prepare('
    INSERT INTO users (first_name, middle_name, last_name, email, password_hash, role, is_admin)
    VALUES (?, NULL, ?, ?, ?, "professor", 1)
');
$insert->execute(['System', 'Admin', $email, $hash]);

echo json_encode([
    'status'   => 'created',
    'message'  => 'Admin user created successfully',
    'email'    => $email,
    'password' => $password,
    'role'     => 'professor (admin)',
], JSON_PRETTY_PRINT) . "\n";
