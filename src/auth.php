<?php
declare(strict_types=1);

function start_session(): void
{
    if (session_status() === PHP_SESSION_NONE) {
        ini_set('session.cookie_httponly', '1');
        ini_set('session.cookie_samesite', 'Lax');
        ini_set('session.use_strict_mode', '1');
        session_name('coderoom_sid');
        session_start();
    }
}

function current_user(): ?array
{
    start_session();
    return $_SESSION['user'] ?? null;
}

function require_auth(): array
{
    $u = current_user();
    if (!$u) {
        json_error('Unauthorized. Please sign in.', 401);
    }
    return $u;
}

function require_role(string $role): array
{
    $u = require_auth();
    if ($u['role'] !== $role) {
        json_error("Forbidden. Only {$role}s can access this resource.", 403);
    }
    return $u;
}

function require_admin(): array
{
    $u = require_auth();
    if (empty($u['is_admin'])) {
        json_error('Forbidden. Administrator privileges required.', 403);
    }
    return $u;
}
