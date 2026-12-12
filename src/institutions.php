<?php
declare(strict_types=1);

/**
 * Single source of truth for "which school does this account belong to?".
 *
 * Every account-creation path must go through resolve_institution_id(). Hardcoding or
 * defaulting an id splits people from the same school into different tenants, which
 * makes join codes fail with "different institution".
 */
function email_domain(string $email): string
{
    $at = strrpos($email, '@');
    return $at === false ? '' : strtolower(trim(substr($email, $at + 1)));
}

/** Matches the email domain, or its closest registered parent (student.wmsu.edu.ph -> wmsu.edu.ph). */
function resolve_institution_id(PDO $pdo, string $email): ?int
{
    $labels = explode('.', email_domain($email));
    $stmt = $pdo->prepare('SELECT id FROM institutions WHERE domain = ? AND status <> "suspended" LIMIT 1');
    while (count($labels) >= 2) {
        $stmt->execute([implode('.', $labels)]);
        $id = $stmt->fetchColumn();
        if ($id !== false) {
            return (int)$id;
        }
        array_shift($labels);
    }
    return null;
}

/** The email domain wins; an explicit id is only used for domains that are not registered. */
function institution_for_account(PDO $pdo, string $email, mixed $explicitId = null): ?int
{
    $resolved = resolve_institution_id($pdo, $email);
    if ($resolved !== null) {
        return $resolved;
    }
    $id = (int)$explicitId;
    if ($id <= 0) {
        return null;
    }
    $stmt = $pdo->prepare('SELECT id FROM institutions WHERE id = ? LIMIT 1');
    $stmt->execute([$id]);
    return $stmt->fetchColumn() !== false ? $id : null;
}
