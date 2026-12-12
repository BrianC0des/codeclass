<?php
declare(strict_types=1);

require_once __DIR__ . '/grader.php';

/**
 * Interactive program runs: the student types into a running program, like a local terminal.
 *
 * PHP requests are short-lived, so a detached worker (terminal_worker.php) owns the container
 * and exchanges data with the API through files in a private session directory:
 *   meta.json  language, owner          input   bytes typed so far (append only)
 *   output     program output           eof     marker: close stdin (Ctrl+D)
 *   stop       marker: kill it          state   JSON { status, exit_code, reason }
 * status: starting -> running -> finished | compile_error | error
 */
const TERMINAL_MAX_SECONDS  = 300;
const TERMINAL_IDLE_SECONDS = 120;
const TERMINAL_CPU_SECONDS  = 10;
const TERMINAL_MAX_OUTPUT   = 262144;
const TERMINAL_MAX_INPUT    = 65536;
const TERMINAL_MAX_SESSIONS = 45;

function terminal_root(): string
{
    $dir = sys_get_temp_dir() . '/coderoom_terminals_' . (function_exists('posix_getuid') ? posix_getuid() : 0);
    if (!is_dir($dir)) {
        @mkdir($dir, 0700, true);
    }
    return $dir;
}

function terminal_state(string $dir): array
{
    $state = json_decode((string)@file_get_contents($dir . '/state'), true);
    return is_array($state) ? $state : ['status' => 'starting', 'exit_code' => null, 'reason' => null];
}

function terminal_write_state(string $dir, string $status, ?int $exitCode = null, ?string $reason = null): void
{
    $tmp = $dir . '/state.tmp';
    file_put_contents($tmp, json_encode(['status' => $status, 'exit_code' => $exitCode, 'reason' => $reason]));
    rename($tmp, $dir . '/state');
}

/** Resolves a session directory, only for the user who started it. */
function terminal_dir(string $id, int $userId): ?string
{
    if (!preg_match('/^[a-f0-9]{32}$/', $id)) {
        return null;
    }
    $dir = terminal_root() . '/' . $id;
    $meta = json_decode((string)@file_get_contents($dir . '/meta.json'), true);
    return is_array($meta) && (int)$meta['user_id'] === $userId ? $dir : null;
}

/** Returns [session id, error]. Starting a new run stops the user's previous one. */
function terminal_start(int $userId, string $language, string $code): array
{
    if (grader_normalize_language($language) === null) {
        return [null, 'Unsupported language.'];
    }
    if (trim($code) === '') {
        return [null, 'There is no code to run yet.'];
    }
    if (strlen($code) > GRADER_MAX_CODE_BYTES) {
        return [null, 'Source code is too large (limit 64 KB).'];
    }

    $active = 0;
    foreach (glob(terminal_root() . '/*', GLOB_ONLYDIR) ?: [] as $dir) {
        $meta = json_decode((string)@file_get_contents($dir . '/meta.json'), true) ?: [];
        $age = time() - (int)($meta['started'] ?? 0);
        $done = !in_array(terminal_state($dir)['status'], ['starting', 'running'], true);
        if ($age > TERMINAL_MAX_SECONDS + 120) {
            grader_rrmdir($dir);
        } elseif (!$done && (int)($meta['user_id'] ?? 0) === $userId) {
            @touch($dir . '/stop');
        } elseif (!$done) {
            $active++;
        }
    }
    if ($active >= TERMINAL_MAX_SESSIONS) {
        return [null, 'Too many programs are running right now. Try again in a moment.'];
    }

    $id = bin2hex(random_bytes(16));
    $dir = terminal_root() . '/' . $id;
    mkdir($dir, 0700);
    file_put_contents($dir . '/code', $code);
    file_put_contents($dir . '/input', '');
    file_put_contents($dir . '/output', '');
    file_put_contents($dir . '/meta.json', json_encode([
        'user_id' => $userId, 'language' => $language, 'started' => time(),
    ]));
    terminal_write_state($dir, 'starting');

    $php = PHP_SAPI === 'cli' || PHP_SAPI === 'cli-server' ? PHP_BINARY : PHP_BINDIR . '/php';
    $proc = proc_open(
        ['setsid', '--fork', $php, __DIR__ . '/terminal_worker.php', $dir],
        [['file', '/dev/null', 'r'], ['file', '/dev/null', 'w'], ['file', '/dev/null', 'w']],
        $pipes
    );
    if (!is_resource($proc) || proc_close($proc) !== 0) {
        grader_rrmdir($dir);
        return [null, 'Could not start the program.'];
    }
    return [$id, null];
}
