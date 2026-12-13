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

$schema = (string)file_get_contents("$root/db/schema.sql");
$schema = preg_replace('/^(DROP DATABASE IF EXISTS|CREATE DATABASE|USE) coderoom\b/m', '$1 ' . DB, $schema, -1, $n);
if ($n !== 3) {
    throw new RuntimeException('schema.sql header changed; refusing to run.');
}
$boot = new PDO($server, $c['user'], $c['pass'], $opts);
$st = $boot->query($schema);
while ($st->nextRowset()) { /* surface errors */ }
$st = null;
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
function startup(): array
{
    $codes = [];
    foreach (['migrate_phase10_institutions_posts.php', 'seed_demo_accounts.php', 'seed_default_admin.php'] as $s) {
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
$school = static fn (string $email) => $pdo->query('SELECT i.domain FROM users u JOIN institutions i ON i.id = u.institution_id WHERE u.email = ' . $pdo->quote($email))->fetchColumn();

echo "Fresh install\n";
$codes = startup();
ok('first start succeeds', array_sum($codes) === 0, $codes);
ok('five demo accounts, all at WMSU', count($users()) === 5 && $school('admin@wmsu.edu.ph') === 'wmsu.edu.ph' && $school('student3@wmsu.edu.ph') === 'wmsu.edu.ph');

echo "Fallback administrator\n";
$pdo->exec('DELETE FROM users');
[$code, $out] = run('seed_default_admin.php');
ok('default admin is created with a school (no default institution id)', $code === 0 && $school('admin@wmsu.edu.ph') === 'wmsu.edu.ph', $code);
$before = $users();
[$code] = run('seed_default_admin.php');
ok('running it again changes nothing', $code === 0 && $users() === $before);
$pdo->exec('UPDATE users SET is_admin = 0');
$before = $users();
[$code] = run('seed_default_admin.php');
ok('an existing non-admin account with that address is left alone', $code === 0 && $users() === $before, $code);
$pdo->exec('DELETE FROM users');
$pdo->exec("UPDATE institutions SET domain = 'renamed.edu.ph' WHERE domain = 'wmsu.edu.ph'");
[$code] = run('seed_default_admin.php');
ok('unregistered domain fails safely instead of using school 1', $code === 0 && $users() === [], $code);
$pdo->exec("UPDATE institutions SET domain = 'wmsu.edu.ph' WHERE domain = 'renamed.edu.ph'");

echo "Repeated startup\n";
startup();
$pdo->exec('UPDATE users SET password_hash = ' . $pdo->quote(password_hash(bin2hex(random_bytes(8)), PASSWORD_DEFAULT)) . ", first_name = 'Renamed', failed_login_attempts = 3 WHERE email = 'prof@wmsu.edu.ph'");
$ids = $pdo->query('SELECT domain, id FROM institutions')->fetchAll(PDO::FETCH_KEY_PAIR);
$add = $pdo->prepare("INSERT INTO users (institution_id, first_name, last_name, email, password_hash, role, is_verified) VALUES (?, 'Test', 'User', ?, 'x', 'student', 1)");
foreach (['a@adzu.edu.ph' => 'adzu.edu.ph', 'z@zppsu.edu.ph' => 'zppsu.edu.ph', 's@student.wmsu.edu.ph' => 'wmsu.edu.ph'] as $email => $domain) {
    $add->execute([$ids[$domain], $email]);
}
$profId = (int)$pdo->query("SELECT user_id FROM users WHERE email = 'prof@wmsu.edu.ph'")->fetchColumn();
$pdo->exec("INSERT INTO rooms (institution_id, created_by, name, join_code) VALUES ({$ids['wmsu.edu.ph']}, $profId, 'Kept', 'KEEP22')");
$before = $users();
$roomsBefore = $pdo->query('SELECT * FROM rooms')->fetchAll();
$codes = startup();
$codes2 = startup();
ok('two more starts succeed', array_sum($codes) + array_sum($codes2) === 0, [$codes, $codes2]);
ok('no account is changed: passwords, names, counters and schools', $users() === $before);
ok('rooms are unchanged', $pdo->query('SELECT * FROM rooms')->fetchAll() === $roomsBefore);
ok('ADZU, ZPPSU and subdomain accounts stay put', $school('a@adzu.edu.ph') === 'adzu.edu.ph' && $school('z@zppsu.edu.ph') === 'zppsu.edu.ph' && $school('s@student.wmsu.edu.ph') === 'wmsu.edu.ph');
ok('handout does not list a changed password', str_contains((string)file_get_contents("$creds/DEMO-ACCOUNTS.md"), 'not reset'));
[$code] = run('seed_demo_accounts.php', ['--reset']);
ok('--reset is the only way to reset a demo account', $code === 0 && $users() !== $before);

require "$root/src/institutions.php";
echo "Domain resolution\n";
ok('parent domain covers a subdomain', resolve_institution_id($pdo, 'x@cs.adzu.edu.ph') === (int)$ids['adzu.edu.ph']);
ok('look-alike and unknown domains resolve to nothing',
    resolve_institution_id($pdo, 'x@evilwmsu.edu.ph') === null
    && resolve_institution_id($pdo, 'x@wmsu.edu.ph.evil.com') === null
    && resolve_institution_id($pdo, 'x@gmail.com') === null
    && resolve_institution_id($pdo, 'x@edu.ph') === null);

$boot->exec('DROP DATABASE ' . DB);
array_map('unlink', glob("$creds/{,.}[!.]*", GLOB_BRACE) ?: []);
rmdir($creds);
echo "\n$pass passed, $fail failed\n";
exit($fail === 0 ? 0 : 1);
