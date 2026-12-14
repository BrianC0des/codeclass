<?php
// Central config. DB credentials come from the git-ignored .env file (never hardcode them).
declare(strict_types=1);

if (!function_exists('load_env')) {
    function load_env(string $path): array
    {
        $vars = [];
        if (!is_readable($path)) {
            return $vars;
        }
        foreach (file($path, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) as $line) {
            if ($line[0] === '#' || !str_contains($line, '=')) {
                continue;
            }
            [$k, $v] = explode('=', $line, 2);
            $vars[trim($k)] = trim($v);
        }
        return $vars;
    }
}

$env = load_env(__DIR__ . '/.env');

// Deadlines are typed as local wall-clock time, so PHP and MySQL must both use the school's zone.
date_default_timezone_set($env['APP_TIMEZONE'] ?? 'Asia/Manila');

return [
    'offline_mode' => filter_var($env['OFFLINE_MODE'] ?? 'false', FILTER_VALIDATE_BOOLEAN),
    // Offers the demo accounts on the sign-in screen, on the server computer only. Keep off in real use.
    'demo_login' => filter_var($env['DEMO_LOGIN'] ?? 'false', FILTER_VALIDATE_BOOLEAN),
    'db' => [
        'host' => $env['DB_HOST'] ?? '127.0.0.1',
        'port' => (int)($env['DB_PORT'] ?? 3306),
        'name' => getenv('CODEROOM_DB_NAME') ?: ($env['DB_NAME'] ?? 'coderoom'),
        'user' => $env['DB_USER'] ?? 'root',
        'pass' => $env['MYSQL_ROOT_PASSWORD'] ?? '',
    ],
    'smtp' => [
        'host' => $env['SMTP_HOST'] ?? '',
        'port' => (int)($env['SMTP_PORT'] ?? 587),
        'user' => $env['SMTP_USER'] ?? '',
        'pass' => $env['SMTP_PASS'] ?? '',
        'from' => $env['SMTP_FROM'] ?? 'noreply@wmsu.edu.ph',
    ],
];
