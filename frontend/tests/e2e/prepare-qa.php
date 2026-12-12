<?php
declare(strict_types=1);

$root = dirname(__DIR__, 3);
$config = require $root . '/config.php';
$db = $config['db'] ?? [];

if (($db['name'] ?? '') !== 'coderoom') {
    throw new RuntimeException('Expected the normal local config as the source; refusing unexpected DB configuration.');
}

$qaDatabase = 'coderoom_qa_1796870632';
$dsn = sprintf(
    'mysql:host=%s;port=%s;dbname=%s;charset=utf8mb4',
    $db['host'],
    $db['port'],
    $qaDatabase
);
$pdo = new PDO($dsn, $db['user'], $db['pass'], [
    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    PDO::ATTR_EMULATE_PREPARES => false,
]);

$accounts = [
    ['prof@wmsu.edu.ph', 'professor'],
    ['student1@wmsu.edu.ph', 'student'],
];
$credentials = [];

foreach ($accounts as [$email, $role]) {
    $secret = bin2hex(random_bytes(16)) . 'A!';
    $stmt = $pdo->prepare(
        'UPDATE users
         SET password_hash = ?, role = ?, is_verified = 1,
             failed_login_attempts = 0, locked_until = NULL
         WHERE email = ? AND role = ?'
    );
    $stmt->execute([password_hash($secret, PASSWORD_DEFAULT), $role, $email, $role]);

    if ($stmt->rowCount() !== 1) {
        throw new RuntimeException('Expected exactly one existing QA account for role: ' . $role);
    }

    $credentials[$role] = ['email' => $email, 'secret' => $secret];
}

// An additional synthetic student account for a teammate, isolated to the QA clone.
$teammateEmail = 'student2@wmsu.edu.ph';
$teammateSecret = bin2hex(random_bytes(16)) . 'A!';
$teammateHash = password_hash($teammateSecret, PASSWORD_DEFAULT);
$pdo->prepare(
    'INSERT INTO users (institution_id, first_name, last_name, email, password_hash, role, is_admin, is_verified, program)
     VALUES (1, ?, ?, ?, ?, \'student\', 0, 1, \'BSCS\')
     ON DUPLICATE KEY UPDATE first_name = VALUES(first_name), last_name = VALUES(last_name),
       password_hash = VALUES(password_hash), role = \'student\', is_admin = 0,
       is_verified = 1, institution_id = 1, failed_login_attempts = 0, locked_until = NULL'
)->execute(['QA', 'Teammate 2', $teammateEmail, $teammateHash]);
$credentials['student_teammate'] = ['email' => $teammateEmail, 'secret' => $teammateSecret];

// Third synthetic student account, isolated to the QA clone.
$thirdStudentEmail = 'student3@wmsu.edu.ph';
$thirdStudentSecret = bin2hex(random_bytes(16)) . 'A!';
$thirdStudentHash = password_hash($thirdStudentSecret, PASSWORD_DEFAULT);
$pdo->prepare(
    'INSERT INTO users (institution_id, first_name, last_name, email, password_hash, role, is_admin, is_verified, program)
     VALUES (1, ?, ?, ?, ?, \'student\', 0, 1, \'BSCS\')
     ON DUPLICATE KEY UPDATE first_name = VALUES(first_name), last_name = VALUES(last_name),
       password_hash = VALUES(password_hash), role = \'student\', is_admin = 0,
       is_verified = 1, institution_id = 1, failed_login_attempts = 0, locked_until = NULL'
)->execute(['QA', 'Teammate 3', $thirdStudentEmail, $thirdStudentHash]);
$credentials['student_teammate_3'] = ['email' => $thirdStudentEmail, 'secret' => $thirdStudentSecret];

// A synthetic administrator is provisioned only in the isolated QA clone for CRUD checks.
$adminEmail = 'qa.admin@wmsu.edu.ph';
$adminSecret = bin2hex(random_bytes(16)) . 'A!';
$adminHash = password_hash($adminSecret, PASSWORD_DEFAULT);
$pdo->prepare(
    'INSERT INTO users (institution_id, first_name, last_name, email, password_hash, role, is_admin, is_verified, program)
     VALUES (1, ?, ?, ?, ?, \'professor\', 1, 1, \'BSCS\')
     ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash), role = \'professor\', is_admin = 1,
       is_verified = 1, institution_id = 1, failed_login_attempts = 0, locked_until = NULL'
)->execute(['QA', 'Administrator', $adminEmail, $adminHash]);
$credentials['admin'] = ['email' => $adminEmail, 'secret' => $adminSecret];

$credentialFile = __DIR__ . '/.qa-credentials.json';
file_put_contents($credentialFile, json_encode($credentials, JSON_PRETTY_PRINT), LOCK_EX);
chmod($credentialFile, 0600);

// Produce a private Markdown handout from the in-memory QA credentials.
$accountRows = [
    ['Platform Admin', 'admin'],
    ['Professor', 'professor'],
    ['Student 1', 'student'],
    ['Student 2', 'student_teammate'],
    ['Student 3', 'student_teammate_3'],
];
$markdown = "# CodeRoom QA / Demo Accounts\n\n";
$markdown .= "> Private credentials for the isolated QA database `{$qaDatabase}`. These accounts are not guaranteed to exist in the school/demo database. Do not commit or share this file publicly.\n\n";
$markdown .= "| Role | Email | Password |\n|---|---|---|\n";
foreach ($accountRows as [$label, $key]) {
    $account = $credentials[$key] ?? null;
    if (!$account || empty($account['email']) || empty($account['secret'])) {
        throw new RuntimeException('Missing generated QA account: ' . $key);
    }
    $markdown .= '| ' . $label . ' | `' . $account['email'] . '` | `' . $account['secret'] . "` |\n";
}
$markdown .= "\n> Keep this file private. Running this preparation script regenerates the passwords and refreshes this handout.\n";
$markdownPath = dirname(__DIR__, 3) . '/DEMO-ACCOUNTS.md';
file_put_contents($markdownPath, $markdown, LOCK_EX);
chmod($markdownPath, 0600);

echo "Prepared professor, student, and administrator QA accounts in {$qaDatabase}.\n";
