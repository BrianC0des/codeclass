<?php
declare(strict_types=1);

/**
 * CodeRoom Docker Sandbox Auto-Grader Engine.
 *
 * Usage:
 *   require 'src/grader.php';
 *   $result = grade_submission('python', $code, [
 *       ['input' => "1 2\n", 'expected_output' => "3\n"],
 *   ]);
 *
 * Result shape:
 *   [
 *     'status'        => 'graded' | 'compile_error' | 'error',
 *     'final_score'   => int 0..100,
 *     'error_message' => string,        // only for compile_error / error
 *     'passed_count'  => int,
 *     'total_count'   => int,
 *     'results'       => [ [ test_results row ... ] ],
 *   ]
 *
 * Each results[] entry maps to a test_results row:
 *   test_index, passed (bool), input, expected_output, actual_output,
 *   status ('passed'|'wrong_answer'|'timeout'|'runtime_error'), stderr, exit_code
 */

const GRADER_TIMEOUT_SECONDS   = 5;
const GRADER_COMPILE_TIMEOUT   = 30;
const GRADER_MAX_OUTPUT_BYTES  = 1048576; // 1 MiB cap per stream

const GRADER_LANGUAGES = [
    'cpp' => [
        'image'   => 'gcc:13',
        'file'    => 'main.cpp',
        'compile' => 'g++ -O2 main.cpp -o main',
        'run'     => './main',
    ],
    'python' => [
        'image'   => 'python:3.12-alpine',
        'file'    => 'main.py',
        'compile' => 'python3 -m py_compile main.py',
        'run'     => 'python3 main.py',
    ],
    'java' => [
        'image'   => 'eclipse-temurin:21-jdk',
        'file'    => 'Main.java',
        'compile' => 'javac Main.java',
        'run'     => 'java -Xmx192m Main',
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

/** Base docker flags shared by compile and run containers. */
function grader_docker_base(string $name, string $workdir, bool $writable): array
{
    return [
        'docker', 'run', '--rm', '-i',
        '--name', $name,
        '--network', 'none',
        '--memory', '256m',
        '--memory-swap', '256m',
        '--cpus', '1.0',
        '--pids-limit', '128',
        '--cap-drop', 'ALL',
        '--security-opt', 'no-new-privileges',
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

/**
 * Grade a submission inside isolated Docker containers.
 *
 * @param string $language   cpp | c++ | python | python3 | java
 * @param string $code       source code
 * @param array  $test_cases list of ['input' => string, 'expected_output' => string]
 */
function grade_submission(string $language, string $code, array $test_cases): array
{
    $lang = grader_normalize_language($language);
    if ($lang === null) {
        return [
            'status' => 'error', 'final_score' => 0,
            'error_message' => "Unsupported language: {$language}",
            'passed_count' => 0, 'total_count' => count($test_cases), 'results' => [],
        ];
    }
    $cfg = GRADER_LANGUAGES[$lang];

    $workdir = sys_get_temp_dir() . '/coderoom_' . bin2hex(random_bytes(8));
    if (!mkdir($workdir, 0777, true) && !is_dir($workdir)) {
        return [
            'status' => 'error', 'final_score' => 0,
            'error_message' => 'Could not create temp directory',
            'passed_count' => 0, 'total_count' => count($test_cases), 'results' => [],
        ];
    }
    chmod($workdir, 0777); // container user must be able to write build artifacts

    try {
        file_put_contents($workdir . '/' . $cfg['file'], $code);
        chmod($workdir . '/' . $cfg['file'], 0644);

        // ---- Compilation step (writable mount) ----
        $cName = 'coderoom-c-' . bin2hex(random_bytes(6));
        $cmd = array_merge(
            grader_docker_base($cName, $workdir, true),
            [$cfg['image'], 'sh', '-c', $cfg['compile']]
        );
        [$exit, $cOut, $cErr, $cTimeout] = grader_exec($cmd, '', GRADER_COMPILE_TIMEOUT, $cName);

        if ($cTimeout || $exit !== 0) {
            $msg = $cTimeout ? 'Compilation timed out' : trim($cErr . "\n" . $cOut);
            return [
                'status' => 'compile_error',
                'final_score' => 0,
                'error_message' => $msg,
                'results' => [],
            ];
        }

        // ---- Execution loop (read-only mount) ----
        $results = [];
        $passedCount = 0;
        $total = count($test_cases);

        foreach (array_values($test_cases) as $i => $tc) {
            $input    = (string) ($tc['input'] ?? '');
            $expected = (string) ($tc['expected_output'] ?? '');

            $rName = 'coderoom-r-' . bin2hex(random_bytes(6));
            $cmd = array_merge(
                grader_docker_base($rName, $workdir, false),
                [$cfg['image'], 'sh', '-c', $cfg['run']]
            );
            [$exit, $stdout, $stderr, $timedOut] = grader_exec($cmd, $input, GRADER_TIMEOUT_SECONDS, $rName);

            $actual = grader_trim_output($stdout);
            if ($timedOut) {
                $status = 'timeout';
                $passed = false;
            } elseif ($exit !== 0) {
                $status = 'runtime_error';
                $passed = false;
            } elseif ($actual === grader_trim_output($expected)) {
                $status = 'passed';
                $passed = true;
            } else {
                $status = 'wrong_answer';
                $passed = false;
            }
            if ($passed) { $passedCount++; }

            $results[] = [
                'test_index'      => $i + 1,
                'passed'          => $passed,
                'status'          => $status,
                'input'           => $input,
                'expected_output' => $expected,
                'actual_output'   => $actual,
                'stderr'          => $stderr,
                'exit_code'       => $exit,
            ];
        }

        return [
            'status'       => 'graded',
            'final_score'  => $total > 0 ? (int) round(($passedCount / $total) * 100) : 0,
            'passed_count' => $passedCount,
            'total_count'  => $total,
            'results'      => $results,
        ];
    } finally {
        grader_rrmdir($workdir);
    }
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
