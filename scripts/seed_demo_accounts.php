<?php
declare(strict_types=1);

require_once __DIR__ . '/../src/db.php';

$pdo = db();

// 1. Reset / Ensure Admin: admin@wmsu.edu.ph
$adminEmail = 'admin@wmsu.edu.ph';
$adminPass = 'admin123';
$adminHash = password_hash($adminPass, PASSWORD_DEFAULT);

$stmt = $pdo->prepare('SELECT user_id FROM users WHERE email = ?');
$stmt->execute([$adminEmail]);
if ($row = $stmt->fetch()) {
    $upd = $pdo->prepare('UPDATE users SET password_hash = ?, role = "professor", is_admin = 1 WHERE user_id = ?');
    $upd->execute([$adminHash, $row['user_id']]);
} else {
    $ins = $pdo->prepare('
        INSERT INTO users (first_name, middle_name, last_name, email, password_hash, role, is_admin)
        VALUES ("System", NULL, "Administrator", ?, ?, "professor", 1)
    ');
    $ins->execute([$adminEmail, $adminHash]);
}

// 2. Also reset bryansaavedra@gmail.com password to password123 so the user can log in with their email
$bryanHash = password_hash('password123', PASSWORD_DEFAULT);
$updBryan = $pdo->prepare('UPDATE users SET password_hash = ?, is_admin = 1 WHERE email = "bryansaavedra@gmail.com"');
$updBryan->execute([$bryanHash]);

// 3. Ensure Professor: prof@wmsu.edu.ph
$profEmail = 'prof@wmsu.edu.ph';
$profPass = 'prof123';
$profHash = password_hash($profPass, PASSWORD_DEFAULT);

$stmt = $pdo->prepare('SELECT user_id FROM users WHERE email = ?');
$stmt->execute([$profEmail]);
if ($row = $stmt->fetch()) {
    $upd = $pdo->prepare('UPDATE users SET password_hash = ?, role = "professor", is_admin = 0 WHERE user_id = ?');
    $upd->execute([$profHash, $row['user_id']]);
} else {
    $ins = $pdo->prepare('
        INSERT INTO users (first_name, middle_name, last_name, email, password_hash, role, is_admin)
        VALUES ("Alan", "M.", "Turing", ?, ?, "professor", 0)
    ');
    $ins->execute([$profEmail, $profHash]);
}

echo json_encode([
    'status' => 'success',
    'accounts' => [
        [
            'role'     => 'Admin (Professor + Admin privileges)',
            'email'    => 'admin@wmsu.edu.ph',
            'password' => 'admin123',
            'note'     => 'Has full access to Overview, Manage Users, My Rooms, and Submissions',
        ],
        [
            'role'     => 'Admin (Your personal account)',
            'email'    => 'bryansaavedra@gmail.com',
            'password' => 'password123',
            'note'     => 'Password reset to password123',
        ],
        [
            'role'     => 'Professor (Standard faculty)',
            'email'    => 'prof@wmsu.edu.ph',
            'password' => 'prof123',
            'note'     => 'Has access to Dashboard, Rooms, Challenges, and Submissions',
        ],
        [
            'role'     => 'Student',
            'email'    => 'student1@wmsu.edu.ph',
            'password' => 'password123',
            'note'     => 'Registered earlier',
        ],
    ]
], JSON_PRETTY_PRINT) . "\n";
