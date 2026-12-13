<?php
/**
 * Rebuilds the throwaway coderoom_test database used by the API and Playwright suites.
 * It never touches the real database: the name is fixed here and checked below.
 */
declare(strict_types=1);

const TEST_DB = 'coderoom_test';
const TEST_PASSWORD = 'Testing-only-1';

$c = (require __DIR__ . '/../config.php')['db'];
$opts = [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION];
$server = "mysql:host={$c['host']};port={$c['port']};charset=utf8mb4";

$schema = (string)file_get_contents(__DIR__ . '/../db/schema.sql');
$schema = preg_replace('/^(DROP DATABASE IF EXISTS|CREATE DATABASE|USE) coderoom\b/m', '$1 ' . TEST_DB, $schema, -1, $n);
if ($n !== 3) {
    throw new RuntimeException('schema.sql header changed; refusing to run against an unknown database.');
}
$boot = new PDO($server, $c['user'], $c['pass'], $opts);
$stmt = $boot->query($schema);
while ($stmt->nextRowset()) { /* surface errors from every statement */ }
$stmt = null;

$pdo = new PDO($server . ';dbname=' . TEST_DB, $c['user'], $c['pass'], $opts);
// Another school holds id 1 so any code that falls back to it fails loudly.
$pdo->exec('DELETE FROM institutions');
$pdo->exec("INSERT INTO institutions (id, name, short_name, domain) VALUES
    (1, 'Metro State University', 'MSU', 'msu.edu.ph'),
    (4, 'Western Mindanao State University', 'WMSU', 'wmsu.edu.ph')");

$hash = password_hash(TEST_PASSWORD, PASSWORD_DEFAULT);
$ins = $pdo->prepare('INSERT INTO users (institution_id, first_name, last_name, email, password_hash, role, is_admin, is_verified, student_number, program, year_level, section)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)');
foreach ([
    [4, 'Amina', 'Admin', 'admin@wmsu.edu.ph', 'professor', 1, null, null],
    [4, 'Paolo', 'Reyes', 'prof@wmsu.edu.ph', 'professor', 0, null, null],
    [4, 'Sari', 'Santos', 'student1@wmsu.edu.ph', 'student', 0, '2024-00001', 'BSCS 2A'],
    [4, 'Migs', 'Cruz', 'student2@wmsu.edu.ph', 'student', 0, '2024-00002', 'BSCS 2A'],
    [1, 'Otto', 'Other', 'student@msu.edu.ph', 'student', 0, '2024-90001', 'BSCS 2A'],
] as [$inst, $first, $last, $email, $role, $admin, $number, $section]) {
    $ins->execute([$inst, $first, $last, $email, $hash, $role, $admin, $number, 'BSCS', $role === 'student' ? '2nd Year' : null, $section]);
}
require_once __DIR__ . '/../src/throttle.php';
// A rebuilt test database starts with fresh rate limits.
array_map('unlink', glob(throttle_dir(TEST_DB) . '/*') ?: []);
echo "Test database ready.\n";
