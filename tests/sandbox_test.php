<?php
/**
 * Runs hostile and ordinary programs through the real Docker grader. No database needed.
 * Run: php tests/sandbox_test.php
 */
declare(strict_types=1);

require __DIR__ . '/../src/grader.php';

$pass = $fail = 0;
function check(string $name, string $lang, string $code, string $input, string $expected, ?string $status = null): void
{
    global $pass, $fail;
    $r = grade_submission($lang, $code, [['input' => $input, 'expected_output' => $expected]]);
    $first = $r['results'][0] ?? [];
    $got = $r['status'] === 'graded' ? ($first['status'] ?? '?') : $r['status'];
    $good = $got === ($status ?? 'passed');
    $good ? $pass++ : $fail++;
    echo $good ? "  ok    $name\n" : "  FAIL  $name " . json_encode([$got, $first['actual_output'] ?? null, substr((string)($first['stderr'] ?? $r['error_message'] ?? ''), 0, 300)]) . "\n";
}

echo "Three languages read input\n";
check('Python', 'Python', "a,b=map(int,input().split())\nprint(a+b)", "2 3\n", '5');
check('C++', 'C++', "#include <iostream>\nint main(){int a,b;std::cin>>a>>b;std::cout<<a+b<<std::endl;}", "2 3\n", '5');
check('Java', 'Java', "import java.util.*;\npublic class Main{public static void main(String[] x){Scanner s=new Scanner(System.in);System.out.println(s.nextInt()+s.nextInt());}}", "2 3\n", '5');

echo "Errors and limits\n";
check('wrong output is not a pass', 'Python', "input()\nprint(9)", "1\n", '1', 'wrong_answer');
check('runtime error', 'Python', "input()\nraise ValueError('x')", "1\n", '1', 'runtime_error');
check('C++ compile error', 'C++', "int main(){ return }", "", '', 'compile_error');
check('Java compile error', 'Java', "public class Main{ oops }", "", '', 'compile_error');
check('infinite loop times out', 'Python', "input()\nwhile True: pass", "1\n", '1', 'timeout');
check('memory is capped', 'Python', "input()\nx=bytearray(2*1024*1024*1024)\nprint(1)", "1\n", '1', 'runtime_error');

echo "Isolation (each program prints BLOCKED when it cannot break out)\n";
$probe = static fn (string $body) => "input()\ntry:\n    $body\n    print('OPEN')\nexcept Exception:\n    print('BLOCKED')";
check('no internet', 'Python', $probe("import socket; socket.create_connection(('1.1.1.1', 53), 2)"), "1\n", 'BLOCKED');
check('cannot reach the database', 'Python', $probe("import socket; socket.create_connection(('172.17.0.1', 3306), 2)"), "1\n", 'BLOCKED');
check('cannot write to the system', 'Python', $probe("open('/etc/x','w')"), "1\n", 'BLOCKED');
check('cannot write beside its own code', 'Python', $probe("open('/work/x','w')"), "1\n", 'BLOCKED');
check('cannot read /etc/shadow', 'Python', $probe("open('/etc/shadow').read()"), "1\n", 'BLOCKED');
check('server folder is not there', 'Python', $probe("open('" . dirname(__DIR__) . "/.env').read()"), "1\n", 'BLOCKED');
check('no server secrets in the environment', 'Python', "input()\nimport os\nprint('LEAK' if any('MYSQL' in k or 'SMTP' in k for k in os.environ) else 'BLOCKED')", "1\n", 'BLOCKED');
check('does not run as root', 'Python', "input()\nimport os\nprint(os.getuid())", "1\n", '65534');
check('no docker socket', 'Python', "input()\nimport os\nprint('OPEN' if os.path.exists('/var/run/docker.sock') else 'BLOCKED')", "1\n", 'BLOCKED');
check('fork bomb is contained', 'Python', "input()\nimport os,time\nn=0\ntry:\n    while n<1000:\n        if os.fork()==0:\n            time.sleep(1); os._exit(0)\n        n+=1\nexcept OSError:\n    pass\nprint('BLOCKED' if n<200 else n)", "1\n", 'BLOCKED');

echo "\n$pass passed, $fail failed\n";
exit($fail === 0 ? 0 : 1);
