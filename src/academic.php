<?php
declare(strict_types=1);

/**
 * Accounts and academic structure helpers (schema version 13).
 * One local deployment: no institutions. Sign-up is limited to the email domains in
 * ALLOWED_EMAIL_DOMAINS (.env, comma-separated, subdomains allowed; default wmsu.edu.ph).
 */

require_once dirname(__DIR__) . '/config.php';
require_once __DIR__ . '/db.php';

const SEMESTERS = ['1st Semester', '2nd Semester', 'Summer'];

function email_domain(string $email): string
{
    $at = strrpos($email, '@');
    return $at === false ? '' : strtolower(trim(substr($email, $at + 1)));
}

/** @return string[] */
function allowed_email_domains(): array
{
    $env = load_env(dirname(__DIR__) . '/.env');
    $raw = getenv('ALLOWED_EMAIL_DOMAINS') ?: ($env['ALLOWED_EMAIL_DOMAINS'] ?? 'wmsu.edu.ph');
    return array_values(array_filter(array_map(static fn ($d) => strtolower(trim($d)), explode(',', $raw))));
}

function email_domain_allowed(string $email): bool
{
    if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
        return false;
    }
    $domain = email_domain($email);
    foreach (allowed_email_domains() as $allowed) {
        if ($domain === $allowed || str_ends_with($domain, '.' . $allowed)) {
            return true;
        }
    }
    return false;
}

function current_term(PDO $pdo): ?array
{
    $row = $pdo->query('SELECT term_id, school_year, semester, status FROM academic_terms WHERE is_current = 1 LIMIT 1')->fetch();
    return $row ? ['term_id' => (int)$row['term_id'], 'school_year' => $row['school_year'], 'semester' => $row['semester'], 'status' => $row['status']] : null;
}

/** The offering for a section in a term, created on first use. The term must be open. */
function ensure_offering(PDO $pdo, int $sectionId, int $termId): int
{
    $term = $pdo->prepare('SELECT status FROM academic_terms WHERE term_id = ?');
    $term->execute([$termId]);
    $status = $term->fetchColumn();
    if ($status === false) {
        throw new InvalidArgumentException('Academic term not found');
    }
    $find = $pdo->prepare('SELECT offering_id FROM section_offerings WHERE section_id = ? AND term_id = ?');
    $find->execute([$sectionId, $termId]);
    $id = $find->fetchColumn();
    if ($id !== false) {
        return (int)$id;
    }
    if ($status === 'closed') {
        throw new InvalidArgumentException('That academic term is closed');
    }
    $sec = $pdo->prepare('SELECT 1 FROM sections WHERE section_id = ?');
    $sec->execute([$sectionId]);
    if ($sec->fetchColumn() === false) {
        throw new InvalidArgumentException('Section not found');
    }
    $pdo->prepare('INSERT INTO section_offerings (section_id, term_id) VALUES (?, ?)')->execute([$sectionId, $termId]);
    return (int)$pdo->lastInsertId();
}

/** Records (or changes) a student's section for the current term. Closed terms are never touched. */
function set_student_section(PDO $pdo, int $studentId, int $sectionId): void
{
    $term = current_term($pdo);
    if ($term === null) {
        throw new InvalidArgumentException('No current academic term is set. Ask the administrator to set one.');
    }
    $offeringId = ensure_offering($pdo, $sectionId, $term['term_id']);
    $pdo->prepare('INSERT INTO student_academic_records (student_id, offering_id, term_id) VALUES (?, ?, ?)
                   ON DUPLICATE KEY UPDATE offering_id = VALUES(offering_id)')
        ->execute([$studentId, $offeringId, $term['term_id']]);
}

/** SQL columns describing a student's section in the current term; join alias prefix `cur_`. */
function current_section_join(string $userAlias = 'u'): string
{
    return "LEFT JOIN academic_terms cur_t ON cur_t.is_current = 1
            LEFT JOIN student_academic_records cur_r ON cur_r.student_id = $userAlias.user_id AND cur_r.term_id = cur_t.term_id
            LEFT JOIN section_offerings cur_o ON cur_o.offering_id = cur_r.offering_id
            LEFT JOIN sections cur_s ON cur_s.section_id = cur_o.section_id
            LEFT JOIN programs cur_p ON cur_p.program_id = cur_s.program_id";
}

const CURRENT_SECTION_COLUMNS = 'cur_s.section_id AS section_id, cur_s.name AS section_name, cur_s.year_level AS year_level, cur_p.code AS program_code';

/** "BSCS 2A" style label. */
function section_label(?string $programCode, mixed $yearLevel, ?string $name): ?string
{
    if ($programCode === null || $name === null) {
        return null;
    }
    return $name === 'ALL' ? "$programCode {$yearLevel} (all)" : "$programCode $name";
}

/** Random temporary password for created/imported accounts (shown once, never stored in clear). */
function temporary_password(): string
{
    $alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
    $out = '';
    for ($i = 0; $i < 12; $i++) {
        $out .= $alphabet[random_int(0, strlen($alphabet) - 1)];
    }
    return $out;
}
