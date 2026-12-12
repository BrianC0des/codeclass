<?php
declare(strict_types=1);

require_once __DIR__ . '/../src/db.php';
require_once __DIR__ . '/../src/institutions.php';

umask(0077);

$root = dirname(__DIR__);
$credentialPath = $root . '/.demo-credentials.json';
$handoutPath = $root . '/DEMO-ACCOUNTS.md';

$accounts = [
    'admin' => ['email' => 'admin@wmsu.edu.ph', 'first_name' => 'System', 'last_name' => 'Admin', 'role' => 'professor', 'is_admin' => 1],
    'professor' => ['email' => 'prof@wmsu.edu.ph', 'first_name' => 'Demo', 'last_name' => 'Professor', 'role' => 'professor', 'is_admin' => 0],
    'student1' => ['email' => 'student1@wmsu.edu.ph', 'first_name' => 'Demo', 'last_name' => 'Student 1', 'role' => 'student', 'is_admin' => 0],
    'student2' => ['email' => 'student2@wmsu.edu.ph', 'first_name' => 'Demo', 'last_name' => 'Student 2', 'role' => 'student', 'is_admin' => 0],
    'student3' => ['email' => 'student3@wmsu.edu.ph', 'first_name' => 'Demo', 'last_name' => 'Student 3', 'role' => 'student', 'is_admin' => 0],
];

$credentials = null;
if (is_file($credentialPath)) {
    $decoded = json_decode((string) file_get_contents($credentialPath), true);
    if (is_array($decoded)) {
        $valid = true;
        foreach ($accounts as $key => $account) {
            if (!isset($decoded[$key]['email'], $decoded[$key]['password'])
                || $decoded[$key]['email'] !== $account['email']
                || !is_string($decoded[$key]['password'])
                || strlen($decoded[$key]['password']) < 24) {
                $valid = false;
                break;
            }
        }
        if ($valid) {
            $credentials = $decoded;
        }
    }
}

if ($credentials === null) {
    $credentials = [];
    foreach ($accounts as $key => $account) {
        $credentials[$key] = [
            'email' => $account['email'],
            'password' => bin2hex(random_bytes(24)) . 'A!',
        ];
    }
    $json = json_encode($credentials, JSON_PRETTY_PRINT | JSON_THROW_ON_ERROR) . PHP_EOL;
    if (file_put_contents($credentialPath, $json, LOCK_EX) === false) {
        throw new RuntimeException('Unable to save private demo credentials.');
    }
    chmod($credentialPath, 0600);
}
chmod($credentialPath, 0600);

$pdo = db();
$institution = resolve_institution_id($pdo, 'demo@wmsu.edu.ph');
if ($institution === null) {
    throw new RuntimeException('No institution is registered for wmsu.edu.ph.');
}

$pdo->beginTransaction();
try {
    $stmt = $pdo->prepare(
        'INSERT INTO users
            (institution_id, first_name, last_name, email, password_hash, role, is_admin, is_verified,
             failed_login_attempts, locked_until, otp_code, otp_purpose, otp_expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0, NULL, NULL, NULL, NULL)
         ON DUPLICATE KEY UPDATE
            institution_id = VALUES(institution_id), first_name = VALUES(first_name), last_name = VALUES(last_name),
            password_hash = VALUES(password_hash), role = VALUES(role), is_admin = VALUES(is_admin),
            is_verified = 1, failed_login_attempts = 0, locked_until = NULL,
            otp_code = NULL, otp_purpose = NULL, otp_expires_at = NULL'
    );

    foreach ($accounts as $key => $account) {
        $stmt->execute([
            $institution,
            $account['first_name'],
            $account['last_name'],
            $account['email'],
            password_hash($credentials[$key]['password'], PASSWORD_DEFAULT),
            $account['role'],
            $account['is_admin'],
        ]);

        $verify = $pdo->prepare(
            'SELECT password_hash, role, is_admin, is_verified, failed_login_attempts, locked_until
             FROM users WHERE email = ?'
        );
        $verify->execute([$account['email']]);
        $saved = $verify->fetch();
        if (!$saved
            || !password_verify($credentials[$key]['password'], $saved['password_hash'])
            || $saved['role'] !== $account['role']
            || (int) $saved['is_admin'] !== $account['is_admin']
            || (int) $saved['is_verified'] !== 1
            || (int) $saved['failed_login_attempts'] !== 0
            || $saved['locked_until'] !== null) {
            throw new RuntimeException('Demo account verification failed for role: ' . $key);
        }
    }
    $pdo->commit();
} catch (Throwable $error) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    throw $error;
}

$labels = [
    'admin' => 'Platform Admin',
    'professor' => 'Professor',
    'student1' => 'Student 1',
    'student2' => 'Student 2',
    'student3' => 'Student 3',
];
$markdown = "# CodeRoom Demo Accounts\n\n";
$markdown .= "> Private credentials for the database initialized by `./coderoom start`. Keep this file private.\n\n";
$markdown .= "| Role | Email | Password |\n|---|---|---|\n";
foreach ($labels as $key => $label) {
    $markdown .= '| ' . $label . ' | `' . $credentials[$key]['email'] . '` | `' . $credentials[$key]['password'] . "` |\n";
}
$markdown .= "\n> These passwords remain stable across server restarts. The startup routine also clears demo-account login lockouts.\n";
if (file_put_contents($handoutPath, $markdown, LOCK_EX) === false) {
    throw new RuntimeException('Unable to write demo account handout.');
}
chmod($handoutPath, 0600);

echo "Demo accounts ready (1 admin, 1 professor, 3 students).\n";
