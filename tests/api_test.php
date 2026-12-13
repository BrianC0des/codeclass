<?php
/**
 * End-to-end API checks against the throwaway coderoom_test database and real Docker grader.
 * Run: php tests/api_test.php
 */
declare(strict_types=1);

const PORT = 8099;
const PASSWORD = 'Testing-only-1';
$root = dirname(__DIR__);
$cfg = (require "$root/config.php")['db']; // same time zone as the server
passthru(PHP_BINARY . ' ' . escapeshellarg("$root/scripts/setup_test_db.php"), $rc);
if ($rc !== 0) {
    exit(1);
}
$server = proc_open(
    [PHP_BINARY, '-S', '127.0.0.1:' . PORT, '-t', "$root/public", "$root/public/index.php"],
    [['file', '/dev/null', 'r'], ['file', '/dev/null', 'w'], ['file', '/dev/null', 'w']],
    $pipes, null, ['CODEROOM_DB_NAME' => 'coderoom_test', 'PHP_CLI_SERVER_WORKERS' => '6'] + getenv()
);
register_shutdown_function(static function () use ($server) { proc_terminate($server); });
for ($i = 0; $i < 50 && !@fsockopen('127.0.0.1', PORT); $i++) {
    usleep(100000);
}

$codeLog = "$root/storage/logs/otp.log";
$logSize = (int)@filesize($codeLog);
$pass = $fail = 0;
function ok(string $name, bool $cond, mixed $detail = null): void
{
    global $pass, $fail;
    $cond ? $pass++ : $fail++;
    echo $cond ? "  ok    $name\n" : "  FAIL  $name " . json_encode($detail) . "\n";
}
final class Client
{
    private CurlHandle $ch;
    public function __construct(string $email = '')
    {
        $this->ch = curl_init();
        curl_setopt_array($this->ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_COOKIEFILE => '', CURLOPT_TIMEOUT => 90]);
        if ($email !== '') {
            [$s, $b] = $this->call('POST', '/login', ['email' => $email, 'password' => PASSWORD]);
            $s === 200 || throw new RuntimeException("login failed for $email: " . json_encode($b));
        }
    }
    public function call(string $method, string $path, ?array $body = null): array
    {
        curl_setopt_array($this->ch, [
            CURLOPT_URL => 'http://127.0.0.1:' . PORT . '/api' . $path, CURLOPT_CUSTOMREQUEST => $method,
            CURLOPT_HTTPHEADER => ['Content-Type: application/json'], CURLOPT_POSTFIELDS => $body === null ? '' : json_encode($body),
        ]);
        $raw = (string)curl_exec($this->ch);
        return [curl_getinfo($this->ch, CURLINFO_RESPONSE_CODE), json_decode($raw, true) ?? $raw];
    }
}

echo "Schools and joining\n";
$admin = new Client('admin@wmsu.edu.ph');
[$s, $b] = $admin->call('POST', '/admin/users', ['first_name' => 'New', 'last_name' => 'Prof', 'email' => 'newprof@wmsu.edu.ph', 'password' => PASSWORD, 'institution_id' => 1]);
ok('admin-created professor gets the school of the email domain', $s === 201 && $b['user']['institution_id'] === 4, $b);
[$s, $b] = $admin->call('POST', '/admin/users', ['first_name' => 'X', 'last_name' => 'Y', 'email' => 'x@nowhere.edu.ph', 'password' => PASSWORD]);
ok('unknown school is rejected instead of falling back to id 1', $s === 400, $b);
[$s, $b] = $admin->call('POST', '/admin/users/import', ['users' => [['first_name' => 'Csv', 'last_name' => 'Kid', 'email' => 'csv@wmsu.edu.ph', 'student_number' => '2024-00077', 'password' => PASSWORD, 'section' => 'BSCS 2B']]]);
ok('CSV import works', $s === 200 || $s === 201, $b);
[, $b] = $admin->call('POST', '/admin/users/import', ['users' => [
    ['first_name' => 'Csv', 'last_name' => 'Kid', 'email' => 'csv@wmsu.edu.ph'],
    ['first_name' => 'No', 'last_name' => 'Password', 'email' => 'nopass@wmsu.edu.ph'],
    ['first_name' => 'No', 'last_name' => 'School', 'email' => 'a@nowhere.example'],
]]);
[$again] = (new Client())->call('POST', '/login', ['email' => 'csv@wmsu.edu.ph', 'password' => PASSWORD]);
ok('importing someone again keeps their password', $again === 200);
[$temp] = (new Client())->call('POST', '/login', ['email' => 'nopass@wmsu.edu.ph', 'password' => $b['users'][1]['temporary_password'] ?? '']);
[$weak] = (new Client())->call('POST', '/login', ['email' => 'nopass@wmsu.edu.ph', 'password' => 'password123']);
ok('new imports get a random password, not a shared one', $temp === 200 && $weak === 401, [$temp, $weak]);
ok('skipped rows are reported', count($b['skipped']) === 1, $b['skipped']);
[$s, $b] = $admin->call('GET', '/admin/overview');
ok('admin overview has real schools and log entries', count($b['schools']) > 0 && count($b['logs']) > 0, $s);
[$s, $b] = (new Client())->call('POST', '/register', ['first_name' => 'Reg', 'last_name' => 'Istered', 'email' => 'reg@wmsu.edu.ph', 'password' => PASSWORD, 'student_number' => '2024-00088', 'year_level' => '2nd Year', 'section' => 'BSCS 2A']);
ok('self registration works', $s === 201, $b);

$prof = new Client('newprof@wmsu.edu.ph');
[$s, $b] = $prof->call('POST', '/rooms', ['name' => 'Data Structures', 'section' => 'BSCS 2A']);
$room = $b['room'];
ok('professor creates a room', $s === 201, $b);
$stu = new Client('student1@wmsu.edu.ph');
$messy = ' ' . strtolower(substr($room['join_code'], 0, 3)) . '-' . substr($room['join_code'], 3) . ' ';
[$s, $b] = $stu->call('POST', '/rooms/join', ['join_code' => $messy]);
ok('same-domain student joins (messy code)', $s === 200, $b);
[$s] = (new Client('csv@wmsu.edu.ph'))->call('POST', '/rooms/join', ['join_code' => $room['join_code']]);
ok('CSV-imported student joins', $s === 200);
$other = new Client('student@msu.edu.ph');
[$s] = $other->call('POST', '/rooms/join', ['join_code' => $room['join_code']]);
ok('student from another school is refused', $s === 403);
[$s, $b] = $prof->call('GET', "/rooms/{$room['room_id']}");
ok('professor sees both students', $s === 200 && count($b['students']) === 2, $b);

echo "Announcements\n";
[$s] = $stu->call('POST', "/rooms/{$room['room_id']}/posts", ['body' => 'hi']);
ok('student cannot post', $s === 403);
$prof->call('POST', "/rooms/{$room['room_id']}/posts", ['body' => 'Quiz on Friday']);
[, $b] = $stu->call('GET', "/rooms/{$room['room_id']}");
ok('student reads a saved announcement', ($b['posts'][0]['body'] ?? '') === 'Quiz on Friday', $b['posts'] ?? null);
$postId = $b['posts'][0]['post_id'];
[$s] = $stu->call('POST', "/rooms/{$room['room_id']}/posts/$postId/comments", ['body' => 'Will this cover stacks?']);
[, $b] = $prof->call('GET', "/rooms/{$room['room_id']}");
$comment = $b['posts'][0]['comments'][0] ?? [];
ok('student comments are visible to the class', $s === 201 && ($comment['body'] ?? '') === 'Will this cover stacks?', $b['posts'][0] ?? null);
[$s] = $other->call('POST', "/rooms/{$room['room_id']}/posts/$postId/comments", ['body' => 'outsider']);
ok('student outside the class cannot comment', $s === 403);
[$s] = $stu->call('DELETE', "/rooms/{$room['room_id']}/posts/$postId/comments/{$comment['comment_id']}");
ok('student can delete their own comment', $s === 200);

echo "Challenges and rubrics\n";
$rubric = [
    ['criterion' => 'Tests', 'max_points' => 60, 'is_auto' => true],
    ['criterion' => 'Logic', 'max_points' => 30, 'is_auto' => false, 'levels' => [['label' => 'Full', 'points' => 30], ['label' => 'None', 'points' => 0]]],
    ['criterion' => 'Style', 'max_points' => 10, 'is_auto' => false],
];
$new = ['room_id' => $room['room_id'], 'title' => 'Sum', 'description' => 'Add two numbers', 'language' => 'Python', 'deadline' => date('Y-m-d H:i:s', time() + 86400),
    'rubrics' => $rubric, 'test_cases' => [['input' => "1 2\n", 'expected_output' => '3'], ['input' => "5 5\n", 'expected_output' => '10', 'is_hidden' => 1]]];
$bad = $new;
$bad['rubrics'][0]['max_points'] = 50;
[$s, $b] = $prof->call('POST', '/challenges', $bad);
ok('rubric that does not total 100 is rejected', $s === 400 && str_contains($b['error'], '90'), $b);
[$s, $b] = $prof->call('POST', '/challenges', $new);
$cid = $b['challenge']['challenge_id'] ?? 0;
$ids = array_column($b['challenge']['rubrics'] ?? [], 'id');
ok('criteria get unique ids', $s === 201 && count(array_unique($ids)) === 3, $b);
[, $b] = $stu->call('GET', "/challenges/$cid");
$sid = $b['submission']['submission_id'] ?? 0;
ok('student sees the sample but never the hidden case', count($b['test_cases']) === 1 && $b['hidden_count'] === 1 && !str_contains(json_encode($b), '5 5'), $b);
[$s] = $other->call('GET', "/challenges/$cid");
ok('outsider cannot open it', $s === 403);

echo "Running code\n";
$good = "a, b = map(int, input().split())\nprint(a + b)\n";
[$s, $b] = $stu->call('POST', "/challenges/$cid/run", ['code' => $good, 'custom_cases' => [['input' => '7 8'], ['input' => '1 1', 'expected_output' => '3']]]);
ok('sample and custom cases run', array_column($b['results'] ?? [], 'status') === ['passed', 'finished', 'wrong_answer'] && $b['results'][1]['actual_output'] === '15', $b);
[, $b] = $stu->call('POST', "/challenges/$cid/run", ['code' => 'print(']);
ok('syntax error is reported', $b['status'] === 'compile_error' && str_contains($b['message'], 'SyntaxError'), $b);
[$s, $b] = $stu->call('POST', "/challenges/$cid/terminal", ['code' => "n = input('Name: ')\nprint('Hello', n)\n"]);
$tid = $b['session_id'] ?? '';
$text = '';
$offset = 0;
$sent = false;
for ($i = 0; $i < 150; $i++) {
    [, $b] = $stu->call('GET', "/terminal/$tid?offset=$offset");
    $text .= $b['output'];
    $offset = $b['offset'];
    if (!$sent && str_contains($text, 'Name: ')) {
        $stu->call('POST', "/terminal/$tid/", []);
        $stu->call('POST', "/terminal/$tid", ['text' => "Sari\n"]);
        $sent = true;
    }
    if (!in_array($b['status'], ['starting', 'running'], true)) {
        break;
    }
    usleep(100000);
}
ok('interactive terminal answers typed input', $text === "Name: Hello Sari\n" && $b['exit_code'] === 0, [$text, $b]);
[$s] = $prof->call('GET', "/terminal/$tid?offset=0");
ok('nobody else can read that terminal', $s === 404);

echo "Submitting and grading\n";
[$s] = $stu->call('PUT', "/submissions/$sid", ['code' => $good]);
ok('draft saves', $s === 200);
[$s, $b] = $stu->call('POST', "/submissions/$sid/submit", ['code' => $good]);
ok('submit scores only the automatic part', $s === 200 && $b['final_score'] === 60 && $b['pending_points'] === 40, $b);
[$s] = $stu->call('POST', "/submissions/$sid/submit", ['code' => $good]);
ok('second submit is refused', $s === 409);
[$s, $b] = $prof->call('POST', "/submissions/$sid/review", ['rubric_scores' => [$ids[0] => 60, $ids[1] => 30], 'feedback' => '']);
ok('review needs every criterion', $s === 400 && str_contains($b['error'], 'Style'), $b);
[$s, $b] = $prof->call('POST', "/submissions/$sid/review", ['rubric_scores' => [$ids[0] => 60, $ids[1] => 25, $ids[2] => 99], 'feedback' => 'Nice']);
ok('scores are clamped and totalled by the server', $s === 200 && $b['final_score'] === 95, $b);
[, $b] = $stu->call('GET', "/submissions/$sid");
ok('student sees each criterion score', $b['submission']['rubric_scores'] === [$ids[0] => 60, $ids[1] => 25, $ids[2] => 10] && $b['review']['feedback'] === 'Nice', $b['submission']['rubric_scores']);
[, $full] = $prof->call('GET', "/challenges/$cid");
$full['test_cases'][0]['input'] = "2 1\n";
$full['test_cases'][] = ['input' => "0 0\n", 'expected_output' => '0'];
[$s] = $prof->call('PUT', "/challenges/$cid", ['test_cases' => $full['test_cases']]);
[, $b] = $prof->call('GET', "/submissions/$sid");
ok('editing tests keeps recorded results', $s === 200 && count($b['test_results']) === 2, $b['test_results']);

[$s] = $stu->call('POST', '/activity-log', ['submission_id' => $sid, 'event_type' => 'paste_attempt', 'count' => 2]);
[, $b] = $prof->call('GET', "/rooms/{$room['room_id']}/live-monitor?challenge_id=$cid");
ok('live monitor counts results and paste attempts', max(array_column($b['students'], 'copy_attempts')) === ($s === 200 ? 2 : 0), [$s, $b['students']]);

echo "Bulk approval, locks, sections\n";
$csv = new Client('csv@wmsu.edu.ph');
[$s, $b] = $csv->call('POST', "/challenges/$cid/submit", ['code' => $good]);
[$s2, $b2] = $prof->call('POST', "/rooms/{$room['room_id']}/batch-approve", ['challenge_id' => $cid]);
ok('all-pass work can be bulk approved', $s === 200 && $s2 === 200 && $b2['approved_count'] === 1, [$b, $b2]);
[, $b] = $prof->call('POST', '/challenges', ['title' => 'Later', 'description' => 'Secret text', 'starts_at' => date('Y-m-d H:i:s', time() + 3600)] + $new);
$later = $b['challenge']['challenge_id'];
[, $b] = $stu->call('GET', "/challenges/$later");
[$s] = $stu->call('POST', "/challenges/$later/run", ['code' => $good]);
ok('a scheduled challenge stays sealed until it opens', $b['challenge']['locked'] === true && !str_contains(json_encode($b), 'Secret') && $s === 403, $b);
[, $b] = $prof->call('POST', '/challenges', ['title' => 'Only 2B', 'target_section' => 'bscs 2b'] + $new);
$only = $b['challenge']['challenge_id'];
[$s] = $stu->call('POST', "/challenges/$only/submit", ['code' => $good]);
[$s2] = $csv->call('GET', "/challenges/$only");
ok('section targeting applies to submitting too', $s === 403 && $s2 === 200, [$s, $s2]);
[, $export] = $prof->call('GET', "/rooms/{$room['room_id']}/challenges/export");
[$s, $b] = $prof->call('POST', "/rooms/{$room['room_id']}/challenges/import", $export);
ok('exported challenges can be imported back', $s === 201 && $b['imported'] === 3, $b);

[$s] = $stu->call('PUT', '/settings', ['password' => 'Hijacked-123']);
ok('password cannot change without the current one', $s === 400);
$prof->call('PUT', "/rooms/{$room['room_id']}/archive", ['is_archived' => 1]);
[$s] = (new Client('student2@wmsu.edu.ph'))->call('POST', '/rooms/join', ['join_code' => $room['join_code']]);
ok('archived class cannot be joined', $s === 403);

echo "New student registration to joined class\n";
$db = new PDO("mysql:host={$cfg['host']};port={$cfg['port']};dbname=coderoom_test", $cfg['user'], $cfg['pass'], [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
$db->exec("SET time_zone = '" . date('P') . "'"); // as the server does
$setCode = static function (string $email, string $code, string $purpose) use ($db): void {
    $db->prepare('UPDATE users SET otp_code = ?, otp_purpose = ?, otp_expires_at = DATE_ADD(NOW(), INTERVAL 10 MINUTE) WHERE email = ?')
        ->execute([password_hash($code, PASSWORD_DEFAULT), $purpose, $email]);
};
[, $open] = $prof->call('POST', '/rooms', ['name' => 'Open class']);
$code = $open['room']['join_code'];
$fresh = new Client();
[$s] = $fresh->call('POST', '/login', ['email' => 'reg@wmsu.edu.ph', 'password' => PASSWORD]);
[$s2] = $fresh->call('POST', '/rooms/join', ['join_code' => $code]);
ok('an unverified student has no session', $s2 === 401, [$s, $s2]);
$setCode('reg@wmsu.edu.ph', '123456', 'verify_email');
[$s] = $fresh->call('POST', '/verify-email', ['email' => 'reg@wmsu.edu.ph', 'code' => '123456']);
[$s2] = $fresh->call('POST', '/rooms/join', ['join_code' => $code]);
ok('after verification the new WMSU student joins', $s === 200 && $s2 === 200, [$s, $s2]);

echo "One-time codes\n";
$setCode('student2@wmsu.edu.ph', '654321', 'reset_password');
$anon = new Client();
[$s] = $anon->call('POST', '/resend-otp', ['email' => 'student2@wmsu.edu.ph', 'purpose' => 'reset_password']);
ok('resend cannot mint a reset code without the Student ID check', $s === 400, $s);
$codes = [];
for ($i = 0; $i < 5; $i++) {
    [$codes[]] = $anon->call('POST', '/reset-password', ['email' => 'student2@wmsu.edu.ph', 'code' => '000000', 'new_password' => 'Attacker-123']);
}
[$s] = $anon->call('POST', '/reset-password', ['email' => 'student2@wmsu.edu.ph', 'code' => '654321', 'new_password' => 'Attacker-123']);
ok('five wrong guesses destroy the code', $codes === [400, 400, 400, 400, 429] && $s === 400, [$codes, $s]);
$second = new Client('student2@wmsu.edu.ph');
$setCode('student2@wmsu.edu.ph', '222333', 'reset_password');
[$s] = $anon->call('POST', '/reset-password', ['email' => 'student2@wmsu.edu.ph', 'code' => '222333', 'new_password' => 'Brand-new-123']);
[$s2] = $second->call('GET', '/me');
ok('a password reset signs out existing sessions', $s === 200 && $s2 === 401, [$s, $s2]);
clearstatcache();
ok('issuing codes (registration above) writes nothing to the code log', (int)@filesize($codeLog) === $logSize);

echo "Cross-site requests\n";
$forge = static function (string $origin): int {
    $ch = curl_init('http://127.0.0.1:' . PORT . '/api/logout');
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_POST => true, CURLOPT_POSTFIELDS => '', CURLOPT_HTTPHEADER => ["Origin: $origin"]]);
    curl_exec($ch);
    return curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
};
ok('another LAN machine cannot post here', $forge('http://192.168.10.55') === 403);
ok('the site itself and the dev server can', $forge('http://127.0.0.1:' . PORT) === 200 && $forge('http://localhost:5173') === 200);

echo "Between schools\n";
$db->exec("INSERT INTO institutions (name, short_name, domain) VALUES ('Ateneo', 'ADZU', 'adzu.edu.ph'), ('Poly', 'ZPPSU', 'zppsu.edu.ph')");
$make = static fn (string $email, string $role, int $isAdmin) => $admin->call('POST', '/admin/users', ['first_name' => 'O', 'last_name' => 'Ther', 'email' => $email, 'password' => PASSWORD, 'role' => $role, 'is_admin' => $isAdmin]);
foreach (['adzu', 'zppsu'] as $school) {
    $make("stu@$school.edu.ph", 'student', 0);
    [$s] = (new Client("stu@$school.edu.ph"))->call('POST', '/rooms/join', ['join_code' => $code]);
    ok(strtoupper($school) . ' student cannot join a WMSU class', $s === 403, $s);
}
$make('boss@adzu.edu.ph', 'professor', 1);
$make('teach@adzu.edu.ph', 'professor', 0);
$rid = $open['room']['room_id'];
foreach (['boss' => 'administrator', 'teach' => 'professor'] as $who => $label) {
    $x = new Client("$who@adzu.edu.ph");
    $got = [];
    [$got[]] = $x->call('GET', "/rooms/{$room['room_id']}");
    [$got[]] = $x->call('GET', "/rooms/{$room['room_id']}/live-monitor");
    [$got[]] = $x->call('GET', "/challenges/$cid");
    [$got[]] = $x->call('GET', "/submissions/$sid");
    [$got[]] = $x->call('POST', "/submissions/$sid/review", ['rubric_scores' => []]);
    [$got[]] = $x->call('PUT', "/challenges/$cid", ['title' => 'Taken']);
    [$got[]] = $x->call('DELETE', "/rooms/{$room['room_id']}");
    [, $list] = $x->call('GET', '/rooms');
    [, $subs] = $x->call('GET', '/submissions');
    [, $dash] = $x->call('GET', '/dashboard');
    ok("another school's $label sees none of it on the dashboard", $dash['rooms'] === 0 && $dash['submissions'] === 0 && $dash['pending_reviews'] === [] && $dash['high_activity'] === [], $dash);
    ok("another school's $label is refused everywhere", array_unique($got) === [403] && $list['rooms'] === [] && $subs['submissions'] === [], [$got, $list, $subs]);
}
(new Client('boss@adzu.edu.ph'))->call('POST', '/academic-term', ['term_mode' => 'manual', 'school_year' => '2031-2032', 'semester' => 'Summer']);
[, $mine] = $prof->call('GET', '/academic-term');
[, $theirs] = (new Client('teach@adzu.edu.ph'))->call('GET', '/academic-term');
ok('each school sets its own academic term', $theirs['active_school_year'] === '2031-2032' && $mine['active_school_year'] !== '2031-2032', [$mine['active_school_year'], $theirs['active_school_year']]);

echo "Integrity\n";
$moved = $rubric;
[$moved[0]['max_points'], $moved[1]['max_points']] = [50, 40];
foreach ($moved as $i => &$m) {
    $m['id'] = $ids[$i];
}
unset($m);
[$s] = $prof->call('PUT', "/challenges/$cid", ['rubrics' => $moved]);
ok('points are locked once work is submitted', $s === 409, $s);
$worded = $moved;
[$worded[0]['max_points'], $worded[1]['max_points']] = [60, 30];
$worded[0]['criterion'] = 'Correct output';
[$s] = $prof->call('PUT', "/challenges/$cid", ['rubrics' => $worded]);
ok('rubric wording can still be edited', $s === 200, $s);
[, $all] = $admin->call('GET', '/admin/users');
$uid = array_column($all['users'], 'user_id', 'email')['student1@wmsu.edu.ph'];
[$s, $b] = $admin->call('DELETE', "/admin/users/$uid");
ok('deleting a student with work is refused cleanly', $s === 409, [$s, $b]);

echo "\n$pass passed, $fail failed\n";
exit($fail === 0 ? 0 : 1);
