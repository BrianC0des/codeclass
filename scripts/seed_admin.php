<?php
// Creates the first admin (a professor with is_admin = 1). Run once from the terminal:
//   php scripts/seed_admin.php
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    exit("CLI only.\n");
}
require __DIR__ . '/../src/db.php';
require __DIR__ . '/../src/institutions.php';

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
$institutionId = resolve_institution_id($pdo, $email);
if ($institutionId === null) {
    exit("No school is registered for that email domain.\n");
}
$stmt = $pdo->prepare(
    "INSERT INTO users (institution_id, first_name, middle_name, last_name, email, password_hash, role, is_admin, is_verified)
     VALUES (?, ?, ?, ?, ?, ?, 'professor', 1, 1)"
);
try {
    $stmt->execute([$institutionId, $first, $middle !== '' ? $middle : null, $last, $email, password_hash($pass, PASSWORD_DEFAULT)]);
    echo "Admin created: $email\n";
} catch (PDOException $e) {
    echo $e->getCode() === '23000' ? "That email already exists.\n" : "Error: " . $e->getMessage() . "\n";
}
