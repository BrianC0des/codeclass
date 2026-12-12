<?php
/** Detached process that owns one interactive run. See terminal.php for the file protocol. */
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    exit(1);
}
require_once __DIR__ . '/terminal.php';

$dir = (string)($argv[1] ?? '');
if ($dir === '' || dirname($dir) !== terminal_root() || !is_file($dir . '/meta.json')) {
    exit(1);
}
set_time_limit(0);

$meta = json_decode((string)file_get_contents($dir . '/meta.json'), true);
$lang = grader_normalize_language((string)$meta['language']);
$cfg = GRADER_LANGUAGES[$lang];
$workdir = sys_get_temp_dir() . '/coderoom_' . bin2hex(random_bytes(8));
$container = 'coderoom-t-' . bin2hex(random_bytes(6));

try {
    mkdir($workdir, 0777);
    chmod($workdir, 0777);
    copy($dir . '/code', $workdir . '/' . $cfg['file']);
    chmod($workdir . '/' . $cfg['file'], 0644);

    $compiled = grader_compile($cfg, $workdir);
    if ($compiled['status'] !== 'ok') {
        file_put_contents($dir . '/output', $compiled['message']);
        terminal_write_state($dir, $compiled['status'], null, $compiled['message']);
        exit;
    }
    if (is_file($dir . '/stop')) {
        terminal_write_state($dir, 'finished', null, 'stopped');
        exit;
    }

    // Prompts printed without a newline must show up immediately, so stdout is unbuffered.
    $run = ['cpp' => 'exec stdbuf -o0 ./main', 'python' => 'exec python3 -u main.py', 'java' => 'exec ' . $cfg['run']][$lang];
    $cmd = array_merge(
        grader_docker_base($container, $workdir, false),
        ['--ulimit', 'cpu=' . TERMINAL_CPU_SECONDS, $cfg['image'], 'sh', '-c', $run . ' 2>&1']
    );
    $proc = proc_open($cmd, [['pipe', 'r'], ['pipe', 'w'], ['pipe', 'w']], $pipes);
    if (!is_resource($proc)) {
        terminal_write_state($dir, 'error', null, 'Could not start the program.');
        exit;
    }
    foreach ($pipes as $p) {
        stream_set_blocking($p, false);
    }
    terminal_write_state($dir, 'running');

    $out = fopen($dir . '/output', 'ab');
    $in = fopen($dir . '/input', 'rb');
    $written = 0;
    $pending = '';
    $stdinOpen = true;
    $start = $last = microtime(true);
    $reason = null;
    $exit = null;

    while (true) {
        $status = proc_get_status($proc);
        if (!$status['running'] && $exit === null) {
            $exit = (int)$status['exitcode'];
        }

        if ($stdinOpen) {
            fseek($in, 0, SEEK_CUR); // clear EOF so newly appended input is seen
            $chunk = (string)fread($in, 8192);
            if ($chunk !== '') {
                $pending .= $chunk;
                $last = microtime(true);
            }
            if ($pending !== '') {
                $n = @fwrite($pipes[0], $pending);
                if ($n === false) {
                    $stdinOpen = false;
                } else {
                    $pending = substr($pending, $n);
                }
            } elseif (is_file($dir . '/eof')) {
                fclose($pipes[0]);
                $stdinOpen = false;
            }
        }

        $read = array_filter([$pipes[1], $pipes[2]], static fn ($p) => !feof($p));
        if ($read) {
            $w = $e = null;
            @stream_select($read, $w, $e, 0, 40000);
            foreach ($read as $p) {
                $chunk = (string)fread($p, 8192);
                if ($chunk === '') {
                    continue;
                }
                $last = microtime(true);
                $room = TERMINAL_MAX_OUTPUT - $written;
                fwrite($out, substr($chunk, 0, max(0, $room)));
                fflush($out);
                $written += strlen($chunk);
            }
        } elseif ($exit !== null) {
            break;
        } else {
            usleep(20000);
        }

        if ($reason === null && $exit === null) {
            $now = microtime(true);
            $reason = match (true) {
                is_file($dir . '/stop')                => 'stopped',
                $written > TERMINAL_MAX_OUTPUT         => 'output_limit',
                $now - $start > TERMINAL_MAX_SECONDS   => 'time_limit',
                $now - $last > TERMINAL_IDLE_SECONDS   => 'idle',
                default                                => null,
            };
            if ($reason !== null) {
                exec('docker kill ' . escapeshellarg($container) . ' >/dev/null 2>&1');
            }
        }
    }
    proc_close($proc);

    if ($reason === null && $exit === 125) {
        terminal_write_state($dir, 'error', null, 'The code runner is not available. Tell your professor.');
    } else {
        // SIGXCPU (24) or the SIGKILL that follows means the CPU limit, not the student's exit code.
        if ($reason === null && in_array($exit, [137, 152], true)) {
            $reason = 'cpu_limit';
        }
        terminal_write_state($dir, 'finished', $exit, $reason);
    }
} catch (Throwable $e) {
    error_log('terminal worker: ' . $e->getMessage());
    terminal_write_state($dir, 'error', null, 'The program could not be run.');
} finally {
    grader_rrmdir($workdir);
}
