<?php
declare(strict_types=1);

// Error handling in development: return clean JSON errors
ini_set('display_errors', '0');
error_reporting(E_ALL);

set_exception_handler(function (Throwable $e) {
    http_response_code(500);
    header('Content-Type: application/json; charset=utf-8');
    error_log((string)$e);
    echo json_encode(['error' => 'An internal server error occurred.']);
    exit;
});

// The site and its API share one origin. Development proxies are accepted only over loopback.
// Make additionally supplies its exact public preview origin to the FIGMA-gated PHP container.
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
if ($origin !== '') {
    $parts = parse_url($origin);
    $originHost = strtolower(($parts['host'] ?? '') . (isset($parts['port']) ? ':' . $parts['port'] : ''));
    $sameOrigin = $originHost !== '' && $originHost === strtolower($_SERVER['HTTP_HOST'] ?? '');
    $loopback = in_array($_SERVER['REMOTE_ADDR'] ?? '', ['127.0.0.1', '::1'], true);
    $devProxy = $loopback && ($parts['port'] ?? 0) === 5173;
    $figmaUrl = getenv('FIGMA_PUBLIC_URL') ?: '';
    $figmaParts = $figmaUrl !== '' ? parse_url($figmaUrl) : [];
    $figmaHost = strtolower(($figmaParts['host'] ?? '') . (isset($figmaParts['port']) ? ':' . $figmaParts['port'] : ''));
    $figmaProxy = getenv('FIGMA') === '1' && $loopback && $figmaHost !== '' && $originHost === $figmaHost;
    if (!$sameOrigin && !$devProxy && !$figmaProxy && !in_array($_SERVER['REQUEST_METHOD'] ?? 'GET', ['GET', 'HEAD'], true)) {
        http_response_code(403);
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode(['error' => 'Cross-site request refused.']);
        exit;
    }
}
header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: DENY');
header('Referrer-Policy: same-origin');

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
if ($method === 'HEAD') {
    $method = 'GET';
}
if ($method === 'OPTIONS') {
    http_response_code(204);
    exit;
}

$rawUri = $_SERVER['REQUEST_URI'] ?? '/';
$path = parse_url($rawUri, PHP_URL_PATH) ?: '/';

// API Routing
if (str_starts_with($path, '/api/')) {
    require_once __DIR__ . '/../src/response.php';

    if ($method === 'GET' && $path === '/api/health') {
        require_once __DIR__ . '/../src/db.php';
        require_once __DIR__ . '/../src/grader.php';
        $cfg = require __DIR__ . '/../config.php';
        $dbOk = false;
        $dbErr = null;
        try {
            db()->query('SELECT 1');
            $dbOk = true;
        } catch (Throwable $e) {
            error_log((string)$e);
            $dbErr = 'Database is not reachable.';
        }
        $distReady = is_file(__DIR__ . '/dist/index.html');
        $grader = grader_check_environment();
        $ok = $dbOk && $distReady;
        json_response([
            'ok'           => $ok,
            'offline_mode' => !empty($cfg['offline_mode']),
            'database'     => ['ok' => $dbOk, 'error' => $dbErr],
            'frontend'     => ['dist_ready' => $distReady],
            'grader'       => $grader,
        ], $ok ? 200 : 503);
    }

    require_once __DIR__ . '/../src/routes/auth_routes.php';
    require_once __DIR__ . '/../src/routes/room_routes.php';
    require_once __DIR__ . '/../src/routes/challenge_routes.php';
    require_once __DIR__ . '/../src/routes/submission_routes.php';
    require_once __DIR__ . '/../src/routes/dashboard_routes.php';
    require_once __DIR__ . '/../src/routes/admin_routes.php';

    if (handle_auth_routes($method, $path)) exit;
    if (handle_room_routes($method, $path)) exit;
    if (handle_challenge_routes($method, $path)) exit;
    if (handle_submission_routes($method, $path)) exit;
    if (handle_dashboard_routes($method, $path)) exit;
    if (handle_admin_routes($method, $path)) exit;

    json_error("Endpoint not found: {$method} {$path}", 404);
}

// Serve Frontend Static Assets & SPA Fallback
$distDir = __DIR__ . '/dist';

// Sanitize requested file path
$cleanPath = ltrim($path, '/');
$targetFile = $distDir . '/' . $cleanPath;

if ($cleanPath !== '' && is_file($targetFile) && str_starts_with(realpath($targetFile) ?: '', realpath($distDir) ?: '')) {
    $ext = pathinfo($targetFile, PATHINFO_EXTENSION);
    $mimes = [
        'html' => 'text/html; charset=utf-8',
        'js'   => 'application/javascript; charset=utf-8',
        'css'  => 'text/css; charset=utf-8',
        'json' => 'application/json; charset=utf-8',
        'png'  => 'image/png',
        'jpg'  => 'image/jpeg',
        'jpeg' => 'image/jpeg',
        'svg'  => 'image/svg+xml',
        'ico'  => 'image/x-icon',
        'woff2'=> 'font/woff2',
    ];
    $contentType = $mimes[$ext] ?? mime_content_type($targetFile) ?: 'application/octet-stream';
    header("Content-Type: $contentType");
    readfile($targetFile);
    exit;
}

// Single Page Application Fallback: serve index.html
$indexFile = $distDir . '/index.html';
if (is_file($indexFile)) {
    header('Content-Type: text/html; charset=utf-8');
    readfile($indexFile);
    exit;
}

// Fallback message if dist hasn't been built yet
http_response_code(200);
header('Content-Type: text/plain; charset=utf-8');
echo "CodeRoom PHP Backend is live.\nFrontend bundle not found. Run 'cd frontend && npm run build' to generate public/dist.\n";
