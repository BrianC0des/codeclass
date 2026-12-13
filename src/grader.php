<?php
declare(strict_types=1);

/**
 * CodeRoom Docker Sandbox Auto-Grader Engine & Static Analysis.
 *
 * Usage:
 *   require 'src/grader.php';
 *   $result = grade_submission('python', $code, [
 *       ['input' => "1 2\n", 'expected_output' => "3\n"],
 *   ]);
 *
 * Result shape:
 *   [
 *     'status'           => 'graded' | 'compile_error' | 'error',
 *     'final_score'      => int 0..100,
 *     'error_message'    => string,        // only for compile_error / error
 *     'hardcode_warning' => ?string,
 *     'passed_count'     => int,
 *     'total_count'      => int,
 *     'results'          => [ [ test_results row ... ] ],
 *   ]
 *
 * Each results[] entry maps to a test_results row:
 *   test_index, passed (bool), input, expected_output, actual_output,
 *   status ('passed'|'wrong_answer'|'timeout'|'runtime_error'), stderr, exit_code
 */

const GRADER_TIMEOUT_SECONDS   = 5;
const GRADER_COMPILE_TIMEOUT   = 30;
const GRADER_MAX_OUTPUT_BYTES  = 1048576; // 1 MiB cap per stream
const GRADER_MAX_CODE_BYTES    = 65536;   // reject absurdly large sources
const GRADER_MAX_CONCURRENT    = 4;       // grading jobs allowed at the same time
const GRADER_SLOT_WAIT_SECONDS = 20;      // how long a job waits for a free slot
const GRADER_RUN_BUDGET_SECONDS = 60;     // total wall time for all test runs of one submission
const GRADER_MAX_TIMEOUTS      = 2;       // stop running further tests after this many timeouts

const GRADER_UNAVAILABLE = 'The code runner is not available right now. Your code is saved. Tell your professor.';

const DEFAULT_CHALLENGE_RUBRIC = [
    [
        'id'          => 'correctness',
        'criterion'   => 'Test Case Correctness',
        'description' => 'Passes visible sample and hidden edge-case tests',
        'max_points'  => 60,
        'is_auto'     => true,
    ],
    [
        'id'          => 'efficiency',
        'criterion'   => 'Algorithm & Logic Efficiency',
        'description' => 'Appropriate time/space complexity and clean control flow',
        'max_points'  => 20,
        'is_auto'     => false,
        'levels'      => [['label' => 'Sound approach', 'points' => 20], ['label' => 'Works but roundabout', 'points' => 12], ['label' => 'Major logic gaps', 'points' => 5], ['label' => 'Missing', 'points' => 0]],
    ],
    [
        'id'          => 'style',
        'criterion'   => 'Code Readability & Naming',
        'description' => 'Clear variable naming, modular structure, and formatting',
        'max_points'  => 10,
        'is_auto'     => false,
        'levels'      => [['label' => 'Good', 'points' => 10], ['label' => 'Needs work', 'points' => 5], ['label' => 'Poor', 'points' => 0]],
    ],
    [
        'id'          => 'edge_cases',
        'criterion'   => 'Input Validation & Edge Cases',
        'description' => 'Handles boundary inputs without hardcoding',
        'max_points'  => 10,
        'is_auto'     => false,
        'levels'      => [['label' => 'Good', 'points' => 10], ['label' => 'Needs work', 'points' => 5], ['label' => 'Poor', 'points' => 0]],
    ],
];

const GRADER_LANGUAGES = [
    'cpp' => [
        'image'   => 'gcc:13',
        'file'    => 'main.cpp',
        'compile' => 'g++ -O2 -std=c++17 main.cpp -o main',
        'run'     => './main',
        'timeout' => 3,
    ],
    'python' => [
        'image'   => 'python:3.12-alpine',
        'file'    => 'main.py',
        'compile' => 'python3 -m py_compile main.py',
        'run'     => 'python3 main.py',
        'timeout' => 5,
    ],
    'java' => [
        'image'   => 'eclipse-temurin:21-jdk',
        'file'    => 'Main.java',
        'compile' => 'javac Main.java',
        'run'     => 'java -Xmx192m -XX:+UseSerialGC -XX:-UsePerfData -XX:TieredStopAtLevel=1 Main',
        'timeout' => 6,
    ],
];

function grader_normalize_language(string $language): ?string
{
    $l = strtolower(trim($language));
    $aliases = [
        'c++' => 'cpp', 'cpp' => 'cpp', 'g++' => 'cpp',
        'python' => 'python', 'python3' => 'python', 'py' => 'python',
        'java' => 'java',
    ];
    return $aliases[$l] ?? null;
}

function grader_trim_output(string $s): string
{
    return rtrim(str_replace("\r\n", "\n", $s));
}

/** Remove comments so values mentioned in comments are not mistaken for program output. */
function grader_strip_comments(string $code, string $lang): string
{
    if ($lang === 'python') {
        return preg_replace('/#[^\n]*/', '', $code) ?? $code;
    }
    $code = preg_replace('#/\*.*?\*/#s', '', $code) ?? $code;
    return preg_replace('#//[^\n]*#', '', $code) ?? $code;
}

/** True when the source contains a real way of reading standard input. */
function grader_reads_stdin(string $src, string $lang): bool
{
    $needles = [
        'python' => ['input(', 'sys.stdin', 'fileinput', 'open(0'],
        'java'   => ['Scanner', 'BufferedReader', 'System.in', 'InputStreamReader', 'Console'],
        'cpp'    => ['cin', 'scanf', 'getline', 'getchar', 'fgets', 'fread', 'read(', 'stdin', 'gets('],
    ];
    foreach ($needles[$lang] ?? [] as $n) {
        if (str_contains($src, $n)) {
            return true;
        }
    }
    return false;
}

/**
 * Static check #1 (zeroes the score): the program never reads stdin yet its source contains an expected output.
 * Test cases always supply stdin, so a real solution has to read it. (Loose "has a function with parameters"
 * shortcuts were removed: they let a cheater bypass the check with any helper function.)
 */
function detect_hardcoded_output(string $code, string $language, array $testCases): ?string
{
    $lang = grader_normalize_language($language);
    if ($lang === null) {
        return null;
    }
    $hasInput = false;
    foreach ($testCases as $tc) {
        if (trim((string)($tc['input'] ?? '')) !== '') {
            $hasInput = true;
            break;
        }
    }
    if (!$hasInput) {
        return null;
    }

    $src = grader_strip_comments($code, $lang);
    if (grader_reads_stdin($src, $lang)) {
        return null;
    }

    foreach ($testCases as $tc) {
        $expected = trim((string)($tc['expected_output'] ?? ''));
        if ($expected !== '' && str_contains($src, $expected)) {
            return 'Hardcoded output detected: solution prints expected test output without reading standard input.';
        }
    }
    return null;
}

/**
 * Static check #2 (flag only, score is NOT changed): the source embeds two or more whole test inputs/outputs as
 * string literals, which looks like a lookup table ("if input == ...: print(...)"). Reported for professor review.
 */
function detect_lookup_table(string $code, string $language, array $testCases): ?string
{
    $lang = grader_normalize_language($language);
    if ($lang === null) {
        return null;
    }
    $src = grader_strip_comments($code, $lang);
    $hits = [];
    foreach ($testCases as $tc) {
        foreach (['input', 'expected_output'] as $field) {
            $val = trim((string)($tc[$field] ?? ''));
            if (strlen($val) < 3) {
                continue;
            }
            foreach ([$val, str_replace("\n", '\n', $val)] as $cand) {
                if (preg_match('/(["\'])' . preg_quote($cand, '/') . '\1/', $src)) {
                    $hits[$field . ':' . $val] = true;
                    break;
                }
            }
        }
    }
    return count($hits) >= 2
        ? 'Possible lookup table: the source contains several complete test inputs/outputs as literals. Review manually.'
        : null;
}

/** Line-wise comparison that ignores trailing spaces on each line and trailing blank lines. */
function grader_outputs_match(string $actual, string $expected): bool
{
    $norm = static function (string $s): string {
        $s = str_replace("\r\n", "\n", $s);
        return rtrim((string) preg_replace('/[ \t]+(?=\n|$)/', '', $s));
    };
    return $norm($actual) === $norm($expected);
}

/** Limit how many grading jobs run at once so a whole class submitting together cannot swamp the machine. */
function grader_acquire_slot()
{
    $deadline = microtime(true) + GRADER_SLOT_WAIT_SECONDS;
    do {
        for ($i = 0; $i < GRADER_MAX_CONCURRENT; $i++) {
            $fh = @fopen(sys_get_temp_dir() . "/coderoom_grader_slot_{$i}.lock", 'c');
            if ($fh && flock($fh, LOCK_EX | LOCK_NB)) {
                return $fh;
            }
            if ($fh) {
                fclose($fh);
            }
        }
        usleep(150000);
    } while (microtime(true) < $deadline);
    return null;
}

function grader_release_slot($fh): void
{
    if (is_resource($fh)) {
        flock($fh, LOCK_UN);
        fclose($fh);
    }
}

function grader_fail(string $message, int $total): array
{
    return [
        'status'           => 'error',
        'final_score'      => 0,
        'error_message'    => $message,
        'hardcode_warning' => null,
        'passed_count'     => 0,
        'total_count'      => $total,
        'results'          => [],
    ];
}

/** Base docker flags shared by compile and run containers. */
function grader_docker_base(string $name, string $workdir, bool $writable): array
{
    return [
        'docker', 'run', '--rm', '-i',
        '--pull', 'never', // a missing image must fail at once, not hang on a download
        '--name', $name,
        '--network', 'none',
        '--memory', '256m',
        '--memory-swap', '256m',
        '--cpus', '1.0',
        '--pids-limit', '128',
        '--cap-drop', 'ALL',
        '--security-opt', 'no-new-privileges',
        '--read-only',
        '--tmpfs', '/tmp:rw,size=32m',
        '--user', '65534:65534',
        '--ulimit', 'nofile=256:256',
        '--ulimit', 'fsize=10485760',
        '-e', 'HOME=/tmp',
        '-e', 'PYTHONPYCACHEPREFIX=/tmp',
        '-v', $workdir . ':/work' . ($writable ? '' : ':ro'),
        '-w', '/work',
    ];
}

/**
 * Run a command array with stdin, enforcing a wall-clock timeout.
 * Returns [exit_code, stdout, stderr, timed_out].
 */
function grader_exec(array $cmd, string $stdin, int $timeout, string $container): array
{
    $descriptors = [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']];
    $proc = proc_open($cmd, $descriptors, $pipes);
    if (!is_resource($proc)) {
        return [-1, '', 'Failed to start docker process', false];
    }

    stream_set_blocking($pipes[0], false);
    stream_set_blocking($pipes[1], false);
    stream_set_blocking($pipes[2], false);

    $out = '';
    $err = '';
    $timedOut = false;
    $deadline = microtime(true) + $timeout;
    $toWrite = $stdin;
    $stdinOpen = true;

    if ($toWrite === '') {
        fclose($pipes[0]);
        $stdinOpen = false;
    }

    while (true) {
        $status = proc_get_status($proc);

        $read = [];
        if (!feof($pipes[1])) { $read[] = $pipes[1]; }
        if (!feof($pipes[2])) { $read[] = $pipes[2]; }
        $write = ($stdinOpen) ? [$pipes[0]] : [];
        $except = null;

        if ($read || $write) {
            $remaining = max(0.0, $deadline - microtime(true));
            $sec = (int) floor(min($remaining, 0.2));
            $usec = (int) ((min($remaining, 0.2) - $sec) * 1e6);
            @stream_select($read, $write, $except, $sec, $usec);

            foreach ($write as $w) {
                $n = @fwrite($w, $toWrite);
                if ($n === false) {
                    fclose($pipes[0]);
                    $stdinOpen = false;
                } else {
                    $toWrite = (string) substr($toWrite, $n);
                    if ($toWrite === '') {
                        fclose($pipes[0]);
                        $stdinOpen = false;
                    }
                }
            }
            foreach ($read as $r) {
                $chunk = fread($r, 8192);
                if ($chunk === false || $chunk === '') { continue; }
                if ($r === $pipes[1]) {
                    if (strlen($out) < GRADER_MAX_OUTPUT_BYTES) { $out .= $chunk; }
                } else {
                    if (strlen($err) < GRADER_MAX_OUTPUT_BYTES) { $err .= $chunk; }
                }
            }
        }

        if (!$status['running'] && feof($pipes[1]) && feof($pipes[2])) {
            break;
        }
        if (microtime(true) >= $deadline) {
            $timedOut = true;
            break;
        }
        if (!$read && !$write) {
            usleep(10000);
        }
    }

    if ($timedOut) {
        // Kill the container itself; killing the docker CLI alone would leave it running.
        $kill = proc_open(['docker', 'kill', $container], [1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $kp);
        if (is_resource($kill)) {
            foreach ($kp as $p) { stream_get_contents($p); fclose($p); }
            proc_close($kill);
        }
        proc_terminate($proc, 9);
    }

    if ($stdinOpen && is_resource($pipes[0])) { @fclose($pipes[0]); }
    // Drain what's left (non-blocking) before closing.
    if (!$timedOut) {
        $out .= (string) stream_get_contents($pipes[1]);
        $err .= (string) stream_get_contents($pipes[2]);
    }
    @fclose($pipes[1]);
    @fclose($pipes[2]);
    $exit = proc_close($proc);

    return [$timedOut ? -1 : $exit, $out, $err, $timedOut];
}

function grader_rrmdir(string $dir): void
{
    if (!is_dir($dir)) { return; }
    $items = new RecursiveIteratorIterator(
        new RecursiveDirectoryIterator($dir, FilesystemIterator::SKIP_DOTS),
        RecursiveIteratorIterator::CHILD_FIRST
    );
    foreach ($items as $item) {
        $item->isDir() && !$item->isLink() ? @rmdir($item->getPathname()) : @unlink($item->getPathname());
    }
    @rmdir($dir);
}

/** Compiles the source in $workdir. Returns ['status' => 'ok'|'compile_error'|'error', 'message' => string]. */
function grader_compile(array $cfg, string $workdir): array
{
    $name = 'coderoom-c-' . bin2hex(random_bytes(6));
    // Exit 125 (as for a Docker failure) if the mounted source is missing inside the container.
    $script = 'test -r ' . escapeshellarg($cfg['file']) . ' || exit 125; ' . $cfg['compile'];
    $cmd = array_merge(grader_docker_base($name, $workdir, true), [$cfg['image'], 'sh', '-c', $script]);
    [$exit, $out, $err, $timedOut] = grader_exec($cmd, '', GRADER_COMPILE_TIMEOUT, $name);
    if ($exit === 125) {
        error_log('grader: docker failed: ' . trim($err));
        return ['status' => 'error', 'message' => GRADER_UNAVAILABLE];
    }
    if ($timedOut || $exit !== 0) {
        $msg = $timedOut ? 'Compilation timed out' : trim($err . "\n" . $out);
        return ['status' => 'compile_error', 'message' => substr(str_replace('/work/', '', $msg), 0, 4000)];
    }
    return ['status' => 'ok', 'message' => ''];
}

/**
 * Grade a submission inside isolated Docker containers with anti-hardcode enforcement.
 *
 * @param string $language   cpp | c++ | python | python3 | java
 * @param string $code       source code
 * @param array  $test_cases list of ['input' => string, 'expected_output' => string]
 */
function grade_submission(string $language, string $code, array $test_cases): array
{
    $total = count($test_cases);
    $lang = grader_normalize_language($language);
    if ($lang === null) {
        return grader_fail("Unsupported language: {$language}", $total);
    }
    if (trim($code) === '') {
        return grader_fail('There is no code to run yet. Write your solution first.', $total);
    }
    if (strlen($code) > GRADER_MAX_CODE_BYTES) {
        return grader_fail('Source code is too large (limit 64 KB).', $total);
    }
    @set_time_limit(180);

    // Static check #1: hardcoded output zeroes the score.
    $hardcodeWarning = detect_hardcoded_output($code, $language, $test_cases);
    if ($hardcodeWarning !== null) {
        $results = [];
        foreach (array_values($test_cases) as $i => $tc) {
            $results[] = [
                'test_index'      => $i + 1,
                'passed'          => false,
                'status'          => 'wrong_answer',
                'verdict'         => 'Hardcoded Output',
                'input'           => (string)($tc['input'] ?? ''),
                'expected_output' => (string)($tc['expected_output'] ?? ''),
                'actual_output'   => $hardcodeWarning,
                'stderr'          => $hardcodeWarning,
                'exit_code'       => 1,
                'time_ms'         => 0,
            ];
        }
        return [
            'status'           => 'graded',
            'final_score'      => 0,
            'passed_count'     => 0,
            'total_count'      => $total,
            'hardcode_warning' => $hardcodeWarning,
            'results'          => $results,
        ];
    }

    // Static check #2: lookup-table flag (reported, does not change the score).
    $lookupWarning = detect_lookup_table($code, $language, $test_cases);

    $cfg = GRADER_LANGUAGES[$lang];

    $slot = grader_acquire_slot();
    if ($slot === null) {
        return grader_fail('The grader is busy right now. Please try again in a few seconds.', $total);
    }

    $workdir = sys_get_temp_dir() . '/coderoom_' . bin2hex(random_bytes(8));
    if (!mkdir($workdir, 0777, true) && !is_dir($workdir)) {
        grader_release_slot($slot);
        return grader_fail('Could not create temp directory', $total);
    }
    chmod($workdir, 0777); // container user must be able to write build artifacts

    try {
        file_put_contents($workdir . '/' . $cfg['file'], $code);
        chmod($workdir . '/' . $cfg['file'], 0644);

        // ---- Compilation step (writable mount) ----
        $compiled = grader_compile($cfg, $workdir);
        if ($compiled['status'] === 'error') {
            return grader_fail($compiled['message'], $total);
        }
        if ($compiled['status'] === 'compile_error') {
            return [
                'status'           => 'compile_error',
                'final_score'      => 0,
                'error_message'    => $compiled['message'],
                'hardcode_warning' => null,
                'passed_count'     => 0,
                'total_count'      => $total,
                'results'          => [],
            ];
        }

        // ---- Execution loop (read-only mount) ----
        $results = [];
        $passedCount = 0;
        $timeouts = 0;
        $maxMs = 0;
        $budgetEnd = microtime(true) + GRADER_RUN_BUDGET_SECONDS;

        foreach (array_values($test_cases) as $i => $tc) {
            $input    = (string) ($tc['input'] ?? '');
            $expected = (string) ($tc['expected_output'] ?? '');

            $base = [
                'test_index'      => $i + 1,
                'input'           => $input,
                'expected_output' => $expected,
            ];

            // An infinite loop must not hold the server for (tests x timeout) seconds.
            if ($timeouts >= GRADER_MAX_TIMEOUTS || microtime(true) >= $budgetEnd) {
                $results[] = $base + [
                    'passed' => false, 'status' => 'timeout', 'verdict' => 'Time Limit Exceeded',
                    'actual_output' => '', 'stderr' => 'Not run: earlier tests already exceeded the time limit.',
                    'exit_code' => -1, 'time_ms' => 0,
                ];
                continue;
            }

            $rName = 'coderoom-r-' . bin2hex(random_bytes(6));
            $cmd = array_merge(
                grader_docker_base($rName, $workdir, false),
                [$cfg['image'], 'sh', '-c', $cfg['run']]
            );
            $t0 = microtime(true);
            [$exit, $stdout, $stderr, $timedOut] = grader_exec($cmd, $input, $cfg['timeout'], $rName);
            $ms = (int) round((microtime(true) - $t0) * 1000);
            $maxMs = max($maxMs, $ms);

            if ($exit === 125) { // docker itself failed, which is never the student's fault
                return grader_fail(GRADER_UNAVAILABLE, $total);
            }

            $oom = $exit === 137
                || stripos($stderr, 'OutOfMemoryError') !== false
                || stripos($stderr, 'bad_alloc') !== false
                || stripos($stderr, 'MemoryError') !== false;

            if ($timedOut) {
                $status = 'timeout'; $verdict = 'Time Limit Exceeded'; $passed = false; $timeouts++;
            } elseif (strlen($stdout) >= GRADER_MAX_OUTPUT_BYTES) {
                $status = 'runtime_error'; $verdict = 'Output Limit Exceeded'; $passed = false;
            } elseif ($oom) {
                $status = 'runtime_error'; $verdict = 'Memory Limit Exceeded'; $passed = false;
            } elseif ($exit !== 0) {
                $status = 'runtime_error'; $verdict = 'Runtime Error'; $passed = false;
            } elseif (grader_outputs_match($stdout, $expected)) {
                $status = 'passed'; $verdict = 'Accepted'; $passed = true;
            } else {
                $status = 'wrong_answer'; $verdict = 'Wrong Answer'; $passed = false;
            }
            if ($passed) { $passedCount++; }

            $results[] = $base + [
                'passed'        => $passed,
                'status'        => $status,
                'verdict'       => $verdict,
                'actual_output' => substr(grader_trim_output($stdout), 0, 4000),
                'stderr'        => substr($stderr, 0, 2000),
                'exit_code'     => $exit,
                'time_ms'       => $ms,
            ];
        }

        return [
            'status'           => 'graded',
            'final_score'      => $total > 0 ? (int) round(($passedCount / $total) * 100) : 0,
            'passed_count'     => $passedCount,
            'total_count'      => $total,
            'max_time_ms'      => $maxMs,
            'hardcode_warning' => $lookupWarning,
            'results'          => $results,
        ];
    } finally {
        grader_rrmdir($workdir);
        grader_release_slot($slot);
    }
}

/**
 * Checks whether the Docker daemon is reachable and all language grader images are cached locally.
 */
function grader_check_environment(): array
{
    $dockerOk = false;
    $images = [];
    $missing = [];

    if (function_exists('exec')) {
        $out = [];
        $code = 1;
        @exec('docker info --format "{{.ServerVersion}}" 2>/dev/null', $out, $code);
        $dockerOk = ($code === 0 && !empty($out));

        foreach (GRADER_LANGUAGES as $lang => $spec) {
            $img = $spec['image'];
            $present = false;
            if ($dockerOk) {
                $imgOut = [];
                $imgCode = 1;
                @exec('docker image inspect ' . escapeshellarg($img) . ' >/dev/null 2>&1', $imgOut, $imgCode);
                $present = ($imgCode === 0);
            }
            $images[$lang] = ['image' => $img, 'cached' => $present];
            if (!$present) {
                $missing[] = $img;
            }
        }
    }

    return [
        'docker_reachable' => $dockerOk,
        'images'           => $images,
        'missing_images'   => $missing,
        'ready'            => $dockerOk && empty($missing),
    ];
}

// ---- Optional CLI runner: php src/grader.php <language> <code_file> <tests.json> ----
if (PHP_SAPI === 'cli' && isset($argv[0]) && realpath($argv[0]) === __FILE__) {
    if ($argc < 4) {
        fwrite(STDERR, "Usage: php grader.php <language> <code_file> <tests.json>\n");
        exit(2);
    }
    $code  = file_get_contents($argv[2]);
    $tests = json_decode((string) file_get_contents($argv[3]), true);
    if ($code === false || !is_array($tests)) {
        fwrite(STDERR, "Could not read code file or tests JSON\n");
        exit(2);
    }
    echo json_encode(grade_submission($argv[1], $code, $tests), JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE), "\n";
}
