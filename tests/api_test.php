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
    $pipes, null, ['CODEROOM_DB_NAME' => 'coderoom_test', 'PHP_CLI_SERVER_WORKERS' => '1'] + getenv()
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
            [$s, $b] = $this->call('POST', '/login', ['identifier' => $email, 'password' => PASSWORD]);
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


echo "Accounts and first sign-in\n";
$admin = new Client('admin@wmsu.edu.ph');
[$s, $b] = $admin->call('POST', '/admin/users', ['first_name' => 'New', 'last_name' => 'Prof', 'email' => 'newprof@wmsu.edu.ph', 'role' => 'professor']);
$tempProf = $b['temporary_password'] ?? '';
ok('admin creates a professor with a one-time temporary password', $s === 201 && $b['user']['role'] === 'professor' && strlen($tempProf) >= 12 && $b['user']['must_change_password'] === true, $b);
ok('responses carry no institution or is_admin fields', !str_contains(json_encode($b), 'institution') && !array_key_exists('is_admin', $b['user']), $b);
[$editStatus, $edited] = $admin->call('PUT', '/admin/users/' . $b['user']['user_id'], ['first_name' => 'Updated']);
ok('admin can edit a professor profile', $editStatus === 200 && $edited['user']['first_name'] === 'Updated', $edited);
[$verifyStatus] = $admin->call('POST', '/admin/users/' . $b['user']['user_id'] . '/verify');
ok('legacy email verification override is removed', $verifyStatus === 404, $verifyStatus);
[$s] = (new Client('prof@wmsu.edu.ph'))->call('GET', '/admin/users');
ok('a professor cannot use admin endpoints', $s === 403, $s);
$prof = new Client();
[$s, $b] = $prof->call('POST', '/login', ['email' => 'newprof@wmsu.edu.ph', 'password' => $tempProf]);
ok('temporary password signs in and asks for a change', $s === 200 && $b['user']['must_change_password'] === true, $b);
[$s, $b] = $prof->call('GET', '/rooms');
ok('nothing else works until the password is changed', $s === 403 && ($b['code'] ?? '') === 'password_change_required', [$s, $b]);
[$s] = $prof->call('POST', '/change-password', ['current_password' => $tempProf, 'new_password' => $tempProf]);
ok('the new password must differ', $s === 400, $s);
[$s, $b] = $prof->call('POST', '/change-password', ['current_password' => $tempProf, 'new_password' => PASSWORD]);
[$s2] = $prof->call('GET', '/rooms');
ok('after the change the account works normally', $s === 200 && $b['user']['must_change_password'] === false && $s2 === 200, [$s, $b, $s2]);

[$s, $b] = $admin->call('POST', '/admin/users/import', ['users' => [
    ['first_name' => 'Csv', 'last_name' => 'Professor', 'email' => 'csvprof@wmsu.edu.ph', 'role' => 'professor'],
    ['first_name' => 'Prof', 'last_name' => 'Existing', 'email' => 'prof@wmsu.edu.ph', 'role' => 'professor'],
    ['first_name' => 'Student', 'last_name' => 'Blocked', 'email' => 'blocked@wmsu.edu.ph', 'role' => 'student'],
    ['first_name' => 'Wrong', 'last_name' => 'Role', 'email' => 'wrongrole@wmsu.edu.ph', 'role' => 'student'],
]]);
$csvTemp = $b['created'][0]['temporary_password'] ?? '';
ok('admin import creates professor accounts, reuses existing accounts and skips student rows', $s === 201 && count($b['created']) === 1 && count($b['existing']) === 1 && count($b['skipped']) === 2, $b);
[$weak] = (new Client())->call('POST', '/login', ['identifier' => 'csvprof@wmsu.edu.ph', 'password' => 'password123']);
[$temp, $tb] = (new Client())->call('POST', '/login', ['identifier' => 'csvprof@wmsu.edu.ph', 'password' => $csvTemp]);
ok('imported professor receives a one-time temporary password', $temp === 200 && $weak === 401 && $tb['user']['must_change_password'] === true, [$temp, $weak]);
$csv = new Client();
$csv->call('POST', '/login', ['identifier' => 'csvprof@wmsu.edu.ph', 'password' => $csvTemp]);
$csv->call('POST', '/change-password', ['current_password' => $csvTemp, 'new_password' => PASSWORD]);
[$s] = $admin->call('POST', '/admin/users', ['first_name' => 'No', 'last_name' => 'Student', 'email' => 'nostudent@wmsu.edu.ph', 'role' => 'student']);
ok('admin cannot create student accounts', $s === 403, $s);

[$s, $b] = $admin->call('GET', '/admin/overview');
ok('admin overview has counts and audit entries, no classroom content', $s === 200 && count($b['logs']) > 0 && isset($b['classrooms']) && !isset($b['submissions']), $b);
[$s, $b] = (new Client())->call('GET', '/academic-structure');
ok('academic structure is available for classroom setup', $s === 200 && count($b['programs']) === 2 && count($b['sections']) === 3 && $b['current_term']['school_year'] === '2026-2027', $b);
[$s, $b] = (new Client())->call('POST', '/register', ['first_name' => 'Reg', 'last_name' => 'Istered', 'email' => 'reg@wmsu.edu.ph', 'password' => PASSWORD, 'student_number' => '2024-00088', 'section_id' => 1]);
ok('public self-registration is disabled for local-only accounts', $s === 403 && str_contains($b['error'] ?? '', 'created by your professor'), $b);

echo "Academic terms\n";
[$s, $b] = $admin->call('POST', '/admin/programs', ['code' => 'act-ad', 'name' => 'Associate in Computer Technology']);
ok('admin adds a program', $s === 201 && $b['program']['code'] === 'ACT-AD', $b);
[$s] = $admin->call('POST', '/admin/sections', ['program_id' => 1, 'year_level' => 2, 'name' => '2a']);
ok('duplicate section is refused', $s === 409, $s);
[$s, $b] = $admin->call('POST', '/admin/terms', ['school_year' => '2026-2027', 'semester' => '2nd Semester']);
$nextTerm = array_values(array_filter($b['terms'] ?? [], static fn ($t) => $t['semester'] === '2nd Semester' && $t['school_year'] === '2026-2027'))[0]['term_id'] ?? 0;
ok('admin adds a term', $s === 201 && $nextTerm > 0, $b);
[$s] = $admin->call('POST', '/admin/terms/2/close');
ok('the current term cannot be closed', $s === 409, $s);
[$s] = $admin->call('POST', '/admin/terms/1/current');
ok('a closed term cannot become current', $s === 409, $s);
[$s] = $admin->call('POST', '/admin/terms', ['school_year' => '2026-2028', 'semester' => 'Summer']);
ok('school year must be consecutive years', $s === 400, $s);

echo "Classes and enrollment\n";
[$s, $b] = $prof->call('POST', '/rooms', ['name' => 'Data Structures', 'subject_code' => 'CS 211', 'section_id' => 1]);
$room = $b['room'] ?? [];
ok('professor creates a class for a section in the current term', $s === 201 && $room['section']['label'] === 'BSCS 2A' && $room['term']['term_id'] === 2 && strlen($room['join_code']) === 6, $b);
[$s] = $prof->call('POST', '/rooms', ['name' => 'X', 'subject_code' => 'X', 'section_id' => 1, 'term_id' => 1]);
ok('a class cannot target a closed term without an existing offering', $s === 400, $s);
[$s] = $admin->call('POST', '/rooms', ['name' => 'X', 'subject_code' => 'X', 'section_id' => 1]);
ok('admins cannot create classes', $s === 403, $s);
$stu = new Client('student1@wmsu.edu.ph');
$messy = ' ' . strtolower(substr($room['join_code'], 0, 3)) . '-' . substr($room['join_code'], 3) . ' ';
[$s, $b] = $stu->call('POST', '/rooms/join', ['join_code' => $messy]);
ok('joining (messy code) creates a pending request', $s === 201 && $b['enrollment_status'] === 'pending' && !isset($b['room']['join_code']), $b);
[$s, $b] = $stu->call('GET', "/rooms/{$room['room_id']}");
ok('a pending student sees the class card but no content', $s === 200 && $b['enrollment_status'] === 'pending' && $b['challenges'] === [] && $b['posts'] === [], $b);
$outsider = new Client('student3@wmsu.edu.ph');
$outsider->call('POST', '/rooms/join', ['join_code' => $room['join_code']]);
$prof2 = new Client('prof2@wmsu.edu.ph');
[$s] = $prof2->call('GET', "/rooms/{$room['room_id']}/enrollments");
ok("another professor cannot see this class's requests", $s === 403, $s);
[$s, $b] = $prof->call('GET', "/rooms/{$room['room_id']}/enrollments?status=pending");
$pending = array_column($b['enrollments'] ?? [], 'enrollment_id', 'email');
ok('professor lists pending requests with sections', $s === 200 && count($pending) === 2 && array_key_exists('section_label', $b['enrollments'][0]), $b);
[$s] = $prof2->call('POST', "/rooms/{$room['room_id']}/enrollments/{$pending['student1@wmsu.edu.ph']}", ['action' => 'approve']);
ok('another professor cannot approve', $s === 403, $s);
[$s, $b] = $prof->call('POST', "/rooms/{$room['room_id']}/enrollments/{$pending['student1@wmsu.edu.ph']}", ['action' => 'approve']);
ok('owner approves a request', $s === 200 && $b['status'] === 'active', $b);
[$s, $disabled] = $prof->call('POST', "/rooms/{$room['room_id']}/enrollments/{$pending['student1@wmsu.edu.ph']}", ['action' => 'disable']);
[$disabledAccessStatus, $disabledAccess] = $stu->call('GET', "/rooms/{$room['room_id']}");
[$rejoinStatus, $rejoin] = $stu->call('POST', '/rooms/join', ['join_code' => $room['join_code']]);
ok('professor can disable an active enrollment without deleting it or granting class access', $s === 200 && $disabled['status'] === 'removed' && $disabledAccessStatus === 200 && $disabledAccess['enrollment_status'] === 'removed' && $disabledAccess['challenges'] === [] && $rejoinStatus === 200 && $rejoin['enrollment_status'] === 'removed', [$disabled, $disabledAccess, $rejoin]);
[$s, $enabled] = $prof->call('POST', "/rooms/{$room['room_id']}/enrollments/{$pending['student1@wmsu.edu.ph']}", ['action' => 'enable']);
[$restoredStatus, $restored] = $stu->call('GET', "/rooms/{$room['room_id']}");
ok('professor can re-enable the same enrollment and restore class access', $s === 200 && $enabled['status'] === 'active' && $restoredStatus === 200 && $restored['enrollment_status'] === 'active', [$enabled, $restoredStatus]);
[$s] = $prof->call('POST', "/rooms/{$room['room_id']}/enrollments/{$pending['student1@wmsu.edu.ph']}", ['action' => 'reject']);
ok('an approved student cannot be rejected afterwards', $s === 409, $s);
[$s] = $prof->call('POST', "/rooms/{$room['room_id']}/enrollments/{$pending['student3@wmsu.edu.ph']}", ['action' => 'reject']);
[$s2, $b2] = $outsider->call('GET', "/rooms/{$room['room_id']}");
ok('rejected student sees the rejection and no content', $s === 200 && $b2['enrollment_status'] === 'rejected' && $b2['challenges'] === [], [$s, $b2]);
[$s, $b] = $outsider->call('POST', '/rooms/join', ['join_code' => $room['join_code']]);
ok('a rejected student may ask again', $s === 200 && $b['enrollment_status'] === 'pending', $b);

[$s, $b] = $prof->call('POST', "/rooms/{$room['room_id']}/roster/import", ['users' => [
    ['first_name' => 'Migs', 'last_name' => 'Cruz', 'email' => 'student2@wmsu.edu.ph', 'student_number' => '2024-00002'],
    ['first_name' => 'Imp', 'last_name' => 'Orted', 'email' => 'imported@wmsu.edu.ph', 'student_number' => '2024-00500'],
    ['first_name' => 'Imp', 'last_name' => 'Two', 'email' => 'imported2@wmsu.edu.ph', 'student_number' => '2024-00501'],
    ['first_name' => 'Pro', 'last_name' => 'Fessor', 'email' => 'prof2@wmsu.edu.ph', 'student_number' => '2024-00004'],
]]);
$batchTemp = $b['created'][0]['temporary_password'] ?? '';
ok('professor roster import enrolls existing students, creates new ones and skips non-students', $s === 201 && count($b['existing']) === 1 && count($b['created']) === 2
    && count($b['skipped']) === 1 && strlen($batchTemp) >= 12 && $batchTemp === ($b['created'][1]['temporary_password'] ?? null), $b);
[$s, $mismatch] = $prof->call('POST', "/rooms/{$room['room_id']}/roster/import", ['users' => [['first_name' => 'Migs', 'last_name' => 'Cruz', 'email' => 'student2@wmsu.edu.ph', 'student_number' => '2024-99999']]]);
ok('roster import rejects an email paired with a different Student ID', $s === 201 && count($mismatch['skipped']) === 1 && str_contains($mismatch['skipped'][0]['reason'], 'different Student ID'), $mismatch);
$importedStudent = new Client();
[$loginStatus, $loginResult] = $importedStudent->call('POST', '/login', ['identifier' => '2024-00500', 'password' => $batchTemp]);
[$s, $gate] = $importedStudent->call('GET', '/rooms');
ok('student can sign in using Student ID and must change shared temporary password first', $loginStatus === 200 && $loginResult['user']['must_change_password'] === true && $s === 403 && ($gate['code'] ?? '') === 'password_change_required', [$loginResult, $gate]);
[$s, $changed] = $importedStudent->call('POST', '/change-password', ['current_password' => $batchTemp, 'new_password' => PASSWORD]);
[$s2] = $importedStudent->call('GET', '/rooms');
ok('student can enter after changing the shared temporary password', $s === 200 && $s2 === 200 && $changed['user']['must_change_password'] === false, [$s, $s2, $changed]);
$importedStudent2 = new Client();
[$s, $secondLogin] = $importedStudent2->call('POST', '/login', ['identifier' => '2024-00501', 'password' => $batchTemp]);
ok('the same batch password authenticates the other imported student ID', $s === 200 && $secondLogin['user']['must_change_password'] === true, $secondLogin);
[$s] = $prof2->call('POST', "/rooms/{$room['room_id']}/roster/import", ['users' => [['first_name' => 'A', 'last_name' => 'B', 'email' => 'zz@wmsu.edu.ph', 'student_number' => '2024-00999']]]);
ok('another professor cannot import into this class', $s === 403, $s);
[$s, $b] = $prof->call('GET', "/rooms/{$room['room_id']}");
ok('professor sees four active students and one pending request', $s === 200 && count($b['students']) === 4 && $b['room']['pending_count'] === 1, $b['room'] ?? $b);
[$s, $b] = $prof->call('GET', "/rooms/{$room['room_id']}/roster/export");
ok('roster export lists the class', $s === 200 && count($b['rows']) === 4 && in_array('student_number', $b['columns'], true), $b);
[$s] = $prof2->call('GET', "/rooms/{$room['room_id']}/roster/export");
ok('another professor cannot export it', $s === 403, $s);

echo "Announcements\n";
[$s] = $stu->call('POST', "/rooms/{$room['room_id']}/posts", ['body' => 'hi']);
ok('student cannot post', $s === 403);
$prof->call('POST', "/rooms/{$room['room_id']}/posts", ['body' => 'Quiz on Friday']);
[, $b] = $stu->call('GET', "/rooms/{$room['room_id']}");
ok('student reads a saved announcement', ($b['posts'][0]['body'] ?? '') === 'Quiz on Friday', $b['posts'] ?? null);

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
[$s] = $prof2->call('POST', '/challenges', $new);
ok('another professor cannot add a challenge here', $s === 403, $s);
[$s, $b] = $prof->call('POST', '/challenges', $new);
$cid = $b['challenge']['challenge_id'] ?? 0;
$ids = array_column($b['challenge']['rubrics'] ?? [], 'id');
ok('criteria get unique ids', $s === 201 && count(array_unique($ids)) === 3, $b);
[$s] = $outsider->call('GET', "/challenges/$cid");
ok('a pending student cannot open challenges', $s === 403, $s);
[, $b] = $stu->call('GET', "/challenges/$cid");
$sid = $b['submission']['submission_id'] ?? 0;
ok('student sees the sample but never the hidden case', count($b['test_cases']) === 1 && $b['hidden_count'] === 1 && !str_contains(json_encode($b), '5 5'), $b);

echo "Running code\n";
$good = "a, b = map(int, input().split())\nprint(a + b)\n";
[$s, $b] = $stu->call('POST', "/challenges/$cid/run", ['code' => $good, 'custom_cases' => [['input' => '7 8'], ['input' => '1 1', 'expected_output' => '3']]]);
ok('sample and custom cases run', array_column($b['results'] ?? [], 'status') === ['passed', 'finished', 'wrong_answer'] && $b['results'][1]['actual_output'] === '15', $b);
[, $b] = $stu->call('POST', "/challenges/$cid/run", ['code' => 'print(']);
ok('syntax error is reported', ($b['status'] ?? '') === 'compile_error' && str_contains($b['message'] ?? '', 'SyntaxError'), $b);
[$s, $b] = $stu->call('POST', "/challenges/$cid/terminal", ['code' => "n = input('Name: ')\nprint('Hello', n)\n"]);
$tid = $b['session_id'] ?? '';
$text = '';
$offset = 0;
$sent = false;
for ($i = 0; $i < 150 && $tid !== ''; $i++) {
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
ok('interactive terminal answers typed input', $text === "Name: Hello Sari\n" && ($b['exit_code'] ?? null) === 0, [$text, $b]);

echo "Submitting and grading\n";
[$s] = $stu->call('PUT', "/submissions/$sid", ['code' => $good]);
ok('draft saves', $s === 200);
[$s, $b] = $stu->call('POST', "/submissions/$sid/submit", ['code' => $good]);
ok('submit scores only the automatic part', $s === 200 && $b['final_score'] === 60 && $b['pending_points'] === 40, $b);
[$s] = $stu->call('POST', "/submissions/$sid/submit", ['code' => $good]);
ok('second submit is refused', $s === 409);
[$s] = $stu->call('PUT', "/submissions/$sid", ['code' => 'print(1)']);
ok('submitted code cannot be autosaved over', $s !== 200, $s);
[$s] = $prof2->call('POST', "/submissions/$sid/review", ['rubric_scores' => [$ids[0] => 60, $ids[1] => 30, $ids[2] => 10]]);
ok('another professor cannot grade it', $s === 403, $s);
[$s, $b] = $prof->call('POST', "/submissions/$sid/review", ['rubric_scores' => [$ids[0] => 60, $ids[1] => 30], 'feedback' => '']);
ok('review needs every criterion', $s === 400 && str_contains($b['error'], 'Style'), $b);
[$s, $b] = $prof->call('POST', "/submissions/$sid/review", ['rubric_scores' => [$ids[0] => 60, $ids[1] => 25, $ids[2] => 99], 'feedback' => 'Nice']);
ok('automatic and manual points are stored separately', $s === 200 && $b['final_score'] === 95 && $b['auto_score'] === 60 && $b['manual_score'] === 35, $b);
[, $b] = $stu->call('GET', "/submissions/$sid");
ok('student sees each criterion score', $b['submission']['rubric_scores'] === [$ids[0] => 60, $ids[1] => 25, $ids[2] => 10] && $b['review']['feedback'] === 'Nice', $b['submission'] ?? $b);
[$s] = $admin->call('GET', "/submissions/$sid");
ok('admin cannot read submissions', $s === 403, $s);
[, $full] = $prof->call('GET', "/challenges/$cid");
$full['test_cases'][0]['input'] = "2 1\n";
[$s] = $prof->call('PUT', "/challenges/$cid", ['test_cases' => $full['test_cases']]);
[, $b] = $prof->call('GET', "/submissions/$sid");
ok('test-case edits are refused after submission and results stay intact', $s === 409 && count($b['test_results']) === 2, [$s, $b['test_results'] ?? null]);
[$s] = $prof->call('PUT', "/challenges/$cid", ['language' => 'Java']);
ok('language is locked after submission', $s === 409, $s);

[$s] = $stu->call('POST', '/activity-log', ['submission_id' => $sid, 'event_type' => 'paste_attempt', 'count' => 2]);
[, $b] = $prof->call('GET', "/rooms/{$room['room_id']}/live-monitor?challenge_id=$cid");
ok('live monitor lists all four active students only', count($b['students'] ?? []) === 4, $b['students'] ?? $b);

echo "Bulk approval, locks\n";
$s2c = new Client('student2@wmsu.edu.ph');
[$s, $b] = $s2c->call('POST', "/challenges/$cid/submit", ['code' => $good]);
[$s2, $b2] = $prof->call('POST', "/rooms/{$room['room_id']}/batch-approve", ['challenge_id' => $cid]);
ok('all-pass work can be bulk approved', $s === 200 && $s2 === 200 && $b2['approved_count'] === 1, [$b, $b2]);
[, $b] = $prof->call('POST', '/challenges', ['title' => 'Later', 'description' => 'Secret text', 'starts_at' => date('Y-m-d H:i:s', time() + 3600)] + $new);
$later = $b['challenge']['challenge_id'];
[, $b] = $stu->call('GET', "/challenges/$later");
[$s] = $stu->call('POST', "/challenges/$later/run", ['code' => $good]);
ok('a scheduled challenge stays sealed until it opens', $b['challenge']['locked'] === true && !str_contains(json_encode($b), 'Secret') && $s === 403, $b);
[, $export] = $prof->call('GET', "/rooms/{$room['room_id']}/challenges/export");
[$s, $b] = $prof->call('POST', "/rooms/{$room['room_id']}/challenges/import", $export);
ok('exported challenges can be imported back', $s === 201 && $b['imported'] === 2, $b);
[, $beforeInvalidImport] = $prof->call('GET', "/rooms/{$room['room_id']}/challenges/export");
$invalidBatch = ['challenges' => [$export['challenges'][0], [
    'title' => 'Invalid challenge', 'description' => 'Must not be partially imported.',
    'language' => 'Python', 'difficulty' => 'Medium', 'test_cases' => [],
]]];
[$invalidStatus] = $prof->call('POST', "/rooms/{$room['room_id']}/challenges/import", $invalidBatch);
[, $afterInvalidImport] = $prof->call('GET', "/rooms/{$room['room_id']}/challenges/export");
ok('challenge import rejects invalid test cases and rolls back the whole batch',
    $invalidStatus === 400 && count($afterInvalidImport['challenges'] ?? []) === count($beforeInvalidImport['challenges'] ?? []),
    ['status' => $invalidStatus, 'before' => count($beforeInvalidImport['challenges'] ?? []), 'after' => count($afterInvalidImport['challenges'] ?? [])]);
[$s] = $stu->call('PUT', '/settings', ['password' => 'Hijacked-123']);
ok('password cannot change without the current one', $s === 400);

echo "Leaving, archiving and deleting\n";
$imp = array_column($prof->call('GET', "/rooms/{$room['room_id']}/enrollments?status=active")[1]['enrollments'], 'enrollment_id', 'email');
[$s, $disabled] = $prof->call('POST', "/rooms/{$room['room_id']}/enrollments/{$imp['imported@wmsu.edu.ph']}", ['action' => 'disable']);
[$disabledStatus, $disabledRoom] = $prof->call('GET', "/rooms/{$room['room_id']}");
$disabledStudent = array_values(array_filter($disabledRoom['students'] ?? [], static fn ($student) => (int)$student['enrollment_id'] === (int)$imp['imported@wmsu.edu.ph']))[0] ?? null;
ok('professor disables a student without deleting their enrollment record', $s === 200 && $disabled['status'] === 'removed' && $disabledStatus === 200 && ($disabledStudent['enrollment_status'] ?? null) === 'removed', [$disabled, $disabledStudent]);
[$s] = $stu->call('DELETE', "/rooms/{$room['room_id']}/leave");
[$s2, $b2] = $stu->call('GET', "/rooms/{$room['room_id']}");
[$s3] = $stu->call('GET', "/submissions/$sid");
ok('a student who leaves loses class content but keeps their own graded work', $s === 200 && $b2['enrollment_status'] === 'removed' && $b2['challenges'] === [] && $s3 === 200, [$s, $b2, $s3]);
[$s] = $stu->call('GET', "/challenges/$cid");
ok('a removed student cannot open challenges', $s === 403, $s);
[$s] = $prof->call('DELETE', "/rooms/{$room['room_id']}");
ok('a class with challenges cannot be deleted', $s === 409, $s);
[$s] = $prof->call('DELETE', "/challenges/$cid");
ok('a challenge with submissions cannot be deleted', $s === 409, $s);
$prof->call('PUT', "/rooms/{$room['room_id']}/archive", ['is_archived' => true]);
[$s] = (new Client('student3@wmsu.edu.ph'))->call('POST', '/rooms/join', ['join_code' => $room['join_code']]);
[$s2] = $prof->call('POST', '/challenges', $new);
ok('an archived class accepts no students or new challenges', in_array($s, [401, 403], true) && $s2 === 409, [$s, $s2]);
[, $empty] = $prof->call('POST', '/rooms', ['name' => 'Empty', 'subject_code' => 'CS 0', 'section_id' => 2]);
[$s] = $prof->call('DELETE', "/rooms/{$empty['room']['room_id']}");
ok('an empty class can be deleted', $s === 200, $s);

echo "Local account recovery\n";
$anon = new Client();
[$s] = $anon->call('POST', '/forgot-password', ['email' => 'student2@wmsu.edu.ph']);
ok('email password recovery is disabled on the local server', $s === 503, $s);
[$s] = $anon->call('POST', '/reset-password', ['email' => 'student2@wmsu.edu.ph', 'code' => '123456', 'new_password' => 'Attacker-123']);
ok('email OTP password reset is disabled on the local server', $s === 503, $s);
[$s] = $anon->call('POST', '/resend-otp', ['email' => 'student2@wmsu.edu.ph']);
ok('legacy OTP resend cannot issue codes', $s === 400, $s);
$second = new Client('student2@wmsu.edu.ph');
[, $accountList] = $admin->call('GET', '/admin/users');
$student2 = array_values(array_filter($accountList['users'] ?? [], static fn ($u) => $u['email'] === 'student2@wmsu.edu.ph'))[0] ?? null;
[$s, $reset] = $admin->call('POST', '/admin/users/' . (int)($student2['user_id'] ?? 0) . '/reset-password');
[$oldSession] = $second->call('GET', '/me');
ok('administrator password reset invalidates existing student sessions', $s === 200 && $oldSession === 401 && strlen($reset['temporary_password'] ?? '') >= 12, [$s, $oldSession]);
$resetStudent = new Client();
[$s, $resetLogin] = $resetStudent->call('POST', '/login', ['identifier' => '2024-00002', 'password' => $reset['temporary_password'] ?? '']);
[$gateStatus, $gate] = $resetStudent->call('GET', '/rooms');
ok('reset student logs in with Student ID and must change the new temporary password', $s === 200 && $resetLogin['user']['must_change_password'] === true && $gateStatus === 403 && ($gate['code'] ?? '') === 'password_change_required', [$resetLogin, $gate]);
[$s] = $resetStudent->call('POST', '/change-password', ['current_password' => $reset['temporary_password'], 'new_password' => PASSWORD]);
[$s2] = $resetStudent->call('GET', '/rooms');
ok('reset student returns to normal access after changing password', $s === 200 && $s2 === 200, [$s, $s2]);

echo "Cross-site requests\n";
$forge = static function (string $origin): int {
    $ch = curl_init('http://127.0.0.1:' . PORT . '/api/logout');
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_POST => true, CURLOPT_POSTFIELDS => '', CURLOPT_HTTPHEADER => ["Origin: $origin"]]);
    curl_exec($ch);
    return curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
};
ok('another LAN machine cannot post here', $forge('http://192.168.10.55') === 403);
ok('the site itself and the dev server can', $forge('http://127.0.0.1:' . PORT) === 200 && $forge('http://localhost:5173') === 200);

echo "Isolation\n";
foreach (['prof2@wmsu.edu.ph' => 'another professor', 'admin@wmsu.edu.ph' => 'an administrator'] as $email => $label) {
    $x = new Client($email);
    $got = [];
    [$got[]] = $x->call('GET', "/rooms/{$room['room_id']}");
    [$got[]] = $x->call('GET', "/rooms/{$room['room_id']}/live-monitor");
    [$got[]] = $x->call('GET', "/challenges/$cid");
    [$got[]] = $x->call('GET', "/submissions/$sid");
    [$got[]] = $x->call('POST', "/submissions/$sid/review", ['rubric_scores' => []]);
    [$got[]] = $x->call('PUT', "/challenges/$cid", ['title' => 'Taken']);
    [$got[]] = $x->call('DELETE', "/rooms/{$room['room_id']}");
    [$got[]] = $x->call('PUT', "/rooms/{$room['room_id']}/archive", ['is_archived' => false]);
    ok("$label is refused on this class everywhere", array_unique($got) === [403], $got);
}
[, $list] = $prof2->call('GET', '/rooms');
[, $subs] = $prof2->call('GET', '/submissions');
[, $dash] = $prof2->call('GET', '/dashboard');
ok("another professor's lists and dashboard are empty", $list['rooms'] === [] && $subs['submissions'] === [] && $dash['rooms'] === 0 && $dash['pending_reviews'] === [], [$list, $subs, $dash]);
[$a1] = $admin->call('GET', '/rooms');
[$a2] = $admin->call('GET', '/submissions');
[$a3] = $admin->call('GET', '/dashboard');
ok('admin has no classroom, submission or dashboard access', [$a1, $a2, $a3] === [403, 403, 403], [$a1, $a2, $a3]);

echo "Integrity\n";
$db = new PDO("mysql:host={$cfg['host']};port={$cfg['port']};dbname=coderoom_test", $cfg['user'], $cfg['pass'], [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
$db->exec("SET time_zone = '" . date('P') . "'");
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
ok('administrator cannot delete student accounts', $s === 403, [$s, $b]);
[$s, $b] = $admin->call('PUT', "/admin/users/$uid", ['role' => 'professor']);
ok('administrator cannot edit student profiles or change their role', $s === 403, [$s, $b]);
$profId = array_column($all['users'], 'user_id', 'email')['newprof@wmsu.edu.ph'];
[$s] = $admin->call('PUT', "/admin/users/$profId", ['role' => 'admin']);
ok('a professor who owns classes cannot become an admin', $s === 409, $s);

$studentSession = new Client('student1@wmsu.edu.ph');
[$s] = $admin->call('POST', "/admin/users/$uid/status", ['status' => 'inactive']);
$statusQuery = $db->prepare('SELECT status FROM users WHERE user_id = ?');
$statusQuery->execute([$uid]);
$storedStatus = $statusQuery->fetchColumn();
[$sessionCode] = $studentSession->call('GET', '/dashboard');
[$loginCode] = (new Client())->call('POST', '/login', ['email' => 'student1@wmsu.edu.ph', 'password' => PASSWORD]);
ok('deactivation is persisted and blocks new and existing sessions', $s === 200 && $storedStatus === 'inactive' && $sessionCode === 401 && $loginCode === 403, [$s, $storedStatus, $sessionCode, $loginCode]);
[$s] = $admin->call('POST', "/admin/users/$uid/status", ['status' => 'active']);
[$loginCode] = (new Client())->call('POST', '/login', ['email' => 'student1@wmsu.edu.ph', 'password' => PASSWORD]);
$auditQuery = $db->prepare('SELECT action FROM admin_audit_logs WHERE target_user_id = ? ORDER BY log_id DESC LIMIT 2');
$auditQuery->execute([$uid]);
ok('reactivation restores login and both transitions are audited', $s === 200 && $loginCode === 200 && $auditQuery->fetchAll(PDO::FETCH_COLUMN) === ['user_reactivated', 'user_deactivated'], $loginCode);
$adminId = (int)$db->query("SELECT user_id FROM users WHERE email = 'admin@wmsu.edu.ph'")->fetchColumn();
[$selfCode] = $admin->call('POST', "/admin/users/$adminId/status", ['status' => 'inactive']);
ok('administrator cannot deactivate their own account', $selfCode === 400, $selfCode);
[$s, $b] = $admin->call('POST', "/admin/users/$uid/reset-password");
[$s2, $b2] = (new Client())->call('POST', '/login', ['email' => 'student1@wmsu.edu.ph', 'password' => $b['temporary_password'] ?? '']);
ok('admin password reset issues a temporary password that must be changed', $s === 200 && $s2 === 200 && $b2['user']['must_change_password'] === true, [$s, $s2]);
$records = $db->query('SELECT COUNT(*) FROM student_academic_records WHERE term_id = 1')->fetchColumn();
[$s] = $admin->call('POST', '/admin/terms/1/close');
ok('closing an already-closed term is harmless', $s === 200 && (int)$records === 0, [$s, $records]);

echo "\n$pass passed, $fail failed\n";
exit($fail === 0 ? 0 : 1);
