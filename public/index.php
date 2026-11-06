<?php
declare(strict_types=1);

// Error handling in development: return clean JSON errors
ini_set('display_errors', '0');
error_reporting(E_ALL);

set_exception_handler(function (Throwable $e) {
    http_response_code(500);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['error' => 'Internal server error: ' . $e->getMessage()]);
    exit;
});

// CORS support for development (e.g. Vite dev server on localhost:5173)
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
if ($origin !== '') {
    header("Access-Control-Allow-Origin: $origin");
    header('Access-Control-Allow-Credentials: true');
    header('Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS');
    header('Access-Control-Allow-Headers: Content-Type, Accept, Authorization');
}

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
if ($method === 'OPTIONS') {
    http_response_code(204);
    exit;
}

$rawUri = $_SERVER['REQUEST_URI'] ?? '/';
$path = parse_url($rawUri, PHP_URL_PATH) ?: '/';

// API Routing
if (str_starts_with($path, '/api/')) {
    require_once __DIR__ . '/../src/response.php';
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
