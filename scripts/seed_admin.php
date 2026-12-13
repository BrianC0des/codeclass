<?php
// Creates an admin account (role = admin). Run from the terminal:
//   php scripts/seed_admin.php
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    exit("CLI only.\n");
}
require __DIR__ . '/../src/db.php';

function ask(string $label, bool $required = true, bool $hidden = false): string
{
    while (true) {
        echo $label . ': ';
        if ($hidden) {
            system('stty -echo');
        }
        $v = trim((string)fgets(STDIN));
        if ($hidden) {
            system('stty echo');
            echo "\n";
        }
        if ($v !== '' || !$required) {
            return $v;
        }
        echo "Required.\n";
    }
}

$first  = ask('First name');
$middle = ask('Middle name (optional, Enter to skip)', false);
$last   = ask('Last name');
$email  = ask('Email');
if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
    exit("Invalid email.\n");
}
$pass = ask('Password (min 8 chars)', true, true);
if (strlen($pass) < 8) {
    exit("Password too short.\n");
}

$pdo  = db();
$email = strtolower($email);
$stmt = $pdo->prepare(
    "INSERT INTO users (first_name, middle_name, last_name, email, password_hash, role, is_verified)
     VALUES (?, ?, ?, ?, ?, 'admin', 1)"
);
try {
    $stmt->execute([$first, $middle !== '' ? $middle : null, $last, $email, password_hash($pass, PASSWORD_DEFAULT)]);
    echo "Admin created: $email\n";
} catch (PDOException $e) {
    echo $e->getCode() === '23000' ? "That email already exists.\n" : "Error: " . $e->getMessage() . "\n";
}
