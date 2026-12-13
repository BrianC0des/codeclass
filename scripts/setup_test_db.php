<?php
/**
 * Rebuilds the throwaway coderoom_test database used by the API and Playwright suites.
 * It never touches the real database: the name is fixed here and checked below.
 */
declare(strict_types=1);

const TEST_DB = 'coderoom_test';
const TEST_PASSWORD = 'Testing-only-1';

$c = (require __DIR__ . '/../config.php')['db'];
if (TEST_DB === $c['name'] && getenv('CODEROOM_DB_NAME') !== TEST_DB) {
    throw new RuntimeException('Refusing: the configured application database is named like the test database.');
}
$opts = [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION];
$server = "mysql:host={$c['host']};port={$c['port']};charset=utf8mb4";

$boot = new PDO($server, $c['user'], $c['pass'], $opts);
$boot->exec('DROP DATABASE IF EXISTS `' . TEST_DB . '`');
$boot->exec('CREATE DATABASE `' . TEST_DB . '` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');

$pdo = new PDO($server . ';dbname=' . TEST_DB, $c['user'], $c['pass'], $opts);
$stmt = $pdo->query((string)file_get_contents(__DIR__ . '/../db/schema.sql'));
while ($stmt->nextRowset()) { /* surface errors from every statement */ }
$stmt = null;

$pdo->exec("INSERT INTO programs (program_id, code, name) VALUES (1, 'BSCS', 'BS Computer Science'), (2, 'BSIT', 'BS Information Technology')");
$pdo->exec("INSERT INTO academic_terms (term_id, school_year, semester, status, is_current) VALUES
    (1, '2025-2026', '2nd Semester', 'closed', 0), (2, '2026-2027', '1st Semester', 'open', 1)");
$pdo->exec("INSERT INTO sections (section_id, program_id, year_level, name) VALUES (1, 1, 2, '2A'), (2, 1, 2, '2B'), (3, 2, 1, '1A')");

$hash = password_hash(TEST_PASSWORD, PASSWORD_DEFAULT);
$ins = $pdo->prepare('INSERT INTO users (first_name, last_name, email, password_hash, role, is_verified, student_number) VALUES (?, ?, ?, ?, ?, 1, ?)');
foreach ([
    ['Amina', 'Admin', 'admin@wmsu.edu.ph', 'admin', null],
    ['Paolo', 'Reyes', 'prof@wmsu.edu.ph', 'professor', null],
    ['Quinn', 'Other', 'prof2@wmsu.edu.ph', 'professor', null],
    ['Sari', 'Santos', 'student1@wmsu.edu.ph', 'student', '2024-00001'],
    ['Migs', 'Cruz', 'student2@wmsu.edu.ph', 'student', '2024-00002'],
    ['Otto', 'Outsider', 'student3@wmsu.edu.ph', 'student', '2024-00003'],
] as [$first, $last, $email, $role, $number]) {
    $ins->execute([$first, $last, $email, $hash, $role, $number]);
}
// Students 1 and 2 are in BSCS 2A for the current term.
$pdo->exec('INSERT INTO section_offerings (offering_id, section_id, term_id) VALUES (1, 1, 2)');
$pdo->exec('INSERT INTO student_academic_records (student_id, offering_id, term_id)
            SELECT user_id, 1, 2 FROM users WHERE email IN ("student1@wmsu.edu.ph", "student2@wmsu.edu.ph")');

require_once __DIR__ . '/../src/throttle.php';
// A rebuilt test database starts with fresh rate limits.
array_map('unlink', glob(throttle_dir(TEST_DB) . '/*') ?: []);
echo "Test database ready.\n";
