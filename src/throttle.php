<?php
declare(strict_types=1);

/**
 * Small file-backed counter for limiting one-time-code guesses and requests.
 * Counts hits per key inside a time window; works without a schema change.
 */
function throttle_dir(string $dbName): string
{
    $uid = function_exists('posix_getuid') ? posix_getuid() : 0;
    return sys_get_temp_dir() . "/coderoom_throttle_{$uid}_" . preg_replace('/\W/', '', $dbName);
}

function throttle_hit(string $key, int $windowSeconds): int
{
    $dbName = (require __DIR__ . '/../config.php')['db']['name'];
    $dir = throttle_dir($dbName);
    if (!is_dir($dir)) {
        @mkdir($dir, 0700, true);
    }
    $fh = fopen($dir . '/' . hash('sha256', $key), 'c+');
    if (!$fh || !flock($fh, LOCK_EX)) {
        throw new RuntimeException('Rate limiter is unavailable.'); // fail closed
    }
    $now = time();
    $hits = array_filter(
        array_map('intval', explode("\n", (string)stream_get_contents($fh))),
        static fn (int $t) => $t > $now - $windowSeconds
    );
    $hits[] = $now;
    ftruncate($fh, 0);
    rewind($fh);
    fwrite($fh, implode("\n", array_slice($hits, -100)));
    fclose($fh);
    return count($hits);
}
