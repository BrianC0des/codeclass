<?php
/**
 * Fresh install and repeated startup, run against its own throwaway database.
 * Run: php tests/install_test.php
 */
declare(strict_types=1);

const DB = 'coderoom_install_test';
$root = dirname(__DIR__);
$c = (require "$root/config.php")['db'];
$opts = [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC];
$server = "mysql:host={$c['host']};port={$c['port']};charset=utf8mb4";

$boot = new PDO($server, $c['user'], $c['pass'], $opts);
$boot->exec('DROP DATABASE IF EXISTS ' . DB);
$boot->exec('CREATE DATABASE ' . DB . ' CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
$pdo = new PDO("$server;dbname=" . DB, $c['user'], $c['pass'], $opts);

$creds = sys_get_temp_dir() . '/coderoom_install_' . bin2hex(random_bytes(6));
mkdir($creds, 0700);
$env = ['CODEROOM_DB_NAME' => DB, 'CODEROOM_CREDENTIAL_DIR' => $creds] + getenv();

function run(string $script, array $args = []): array
{
    global $root, $env;
    $p = proc_open([PHP_BINARY, "$root/scripts/$script", ...$args], [1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes, $root, $env);
    $out = stream_get_contents($pipes[1]) . stream_get_contents($pipes[2]);
    return [proc_close($p), $out];
}
/** The same steps, in the same order, as `./coderoom start` (phase 13 is already applied on a clean install). */
function startup(): array
{
    $codes = [];
    foreach (['migrate_phase10_institutions_posts.php', 'migrate_phase11_account_status_and_integrity.php', 'migrate_phase12_remove_subscriptions.php',
              'migrate_phase13_academic_model.php', 'seed_demo_accounts.php', 'seed_default_admin.php'] as $s) {
        $codes[$s] = run($s)[0];
    }
    return $codes;
}
$pass = $fail = 0;
function ok(string $name, bool $cond, mixed $detail = null): void
{
    global $pass, $fail;
    $cond ? $pass++ : $fail++;
    echo $cond ? "  ok    $name\n" : "  FAIL  $name " . json_encode($detail) . "\n";
}
$users = static fn () => $pdo->query('SELECT * FROM users ORDER BY user_id')->fetchAll();
$role = static fn (string $email) => $pdo->query('SELECT role FROM users WHERE email = ' . $pdo->quote($email))->fetchColumn();
$tableCount = static fn () => (int)$pdo->query('SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE()')->fetchColumn();

echo "Fresh install\n";
[$code, $out] = run('install_schema.php');
ok('clean install loads the schema into an empty database', $code === 0 && $tableCount() === 17, $out);
[$code] = run('install_schema.php');
ok('clean install refuses a database that already has tables', $code === 1 && $tableCount() === 17);
$codes = startup();
ok('first start succeeds', array_sum($codes) === 0, $codes);
ok('legacy migrations and phase 13 leave a version-13 schema alone', !$pdo->query("SHOW TABLES LIKE 'institutions'")->fetchColumn()
    && $pdo->query("SELECT setting_value FROM system_settings WHERE setting_key = 'schema_version'")->fetchColumn() === '13');
ok('five demo accounts with real roles', count($users()) === 5 && $role('admin@wmsu.edu.ph') === 'admin' && $role('prof@wmsu.edu.ph') === 'professor' && $role('student3@wmsu.edu.ph') === 'student');

echo "Fallback administrator\n";
$refused = false;
try { $pdo->exec('DELETE FROM users'); } catch (PDOException) { $refused = true; }
ok('the database refuses to delete the last active admin', $refused && $role('admin@wmsu.edu.ph') === 'admin');
$wipe = static function () use ($pdo): void {
    $pdo->exec("UPDATE users SET role = 'professor' WHERE role = 'admin'");
    $pdo->exec('DELETE FROM users');
};
$wipe();
[$code, $out] = run('seed_default_admin.php');
$fallback = $pdo->query("SELECT role, must_change_password FROM users WHERE email = 'admin@wmsu.edu.ph'")->fetch();
ok('default admin is created with the admin role and a forced password change', $code === 0 && $fallback == ['role' => 'admin', 'must_change_password' => 1], [$code, $fallback]);
$before = $users();
[$code] = run('seed_default_admin.php');
ok('running it again changes nothing', $code === 0 && $users() === $before);
$pdo->exec("UPDATE users SET role = 'professor'");
$before = $users();
[$code] = run('seed_default_admin.php');
ok('an existing non-admin account with that address is left alone', $code === 0 && $users() === $before, $code);
$wipe();

echo "Repeated startup\n";
startup();
$pdo->exec('UPDATE users SET password_hash = ' . $pdo->quote(password_hash(bin2hex(random_bytes(8)), PASSWORD_DEFAULT)) . ", first_name = 'Renamed', failed_login_attempts = 3 WHERE email = 'prof@wmsu.edu.ph'");
$pdo->exec("INSERT INTO programs (code, name) VALUES ('BSCS', 'Computer Science')");
$pdo->exec("INSERT INTO academic_terms (school_year, semester, is_current) VALUES ('2026-2027', '1st Semester', 1)");
$pdo->exec("INSERT INTO sections (program_id, year_level, name) SELECT program_id, 2, '2A' FROM programs");
$pdo->exec('INSERT INTO section_offerings (section_id, term_id) SELECT s.section_id, t.term_id FROM sections s, academic_terms t');
$profId = (int)$pdo->query("SELECT user_id FROM users WHERE email = 'prof@wmsu.edu.ph'")->fetchColumn();
$pdo->exec("INSERT INTO rooms (professor_id, offering_id, name, subject_code, join_code) SELECT $profId, offering_id, 'Kept', 'CS 1', 'KEEP22' FROM section_offerings");
$before = $users();
$roomsBefore = $pdo->query('SELECT * FROM rooms')->fetchAll();
$codes = startup();
$codes2 = startup();
ok('two more starts succeed', array_sum($codes) + array_sum($codes2) === 0, [$codes, $codes2]);
ok('no account is changed: passwords, names and counters', $users() === $before);
ok('classes are unchanged', $pdo->query('SELECT * FROM rooms')->fetchAll() === $roomsBefore);
ok('handout does not list a changed password', str_contains((string)file_get_contents("$creds/DEMO-ACCOUNTS.md"), 'not reset'));
[$code] = run('seed_demo_accounts.php', ['--reset']);
ok('--reset is the only way to reset a demo account', $code === 0 && $users() !== $before);

echo "Sign-up email domains\n";
putenv('ALLOWED_EMAIL_DOMAINS=wmsu.edu.ph');
require_once "$root/src/academic.php";
ok('the school domain and its subdomains are accepted', email_domain_allowed('x@wmsu.edu.ph') && email_domain_allowed('x@student.wmsu.edu.ph'));
ok('look-alike and other domains are refused',
    !email_domain_allowed('x@evilwmsu.edu.ph') && !email_domain_allowed('x@wmsu.edu.ph.evil.com') && !email_domain_allowed('x@gmail.com') && !email_domain_allowed('x@edu.ph'));

$boot->exec('DROP DATABASE ' . DB);
array_map('unlink', glob("$creds/{,.}[!.]*", GLOB_BRACE) ?: []);
rmdir($creds);
echo "\n$pass passed, $fail failed\n";
exit($fail === 0 ? 0 : 1);
