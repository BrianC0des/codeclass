<?php
declare(strict_types=1);

/**
 * Account import used by professor classroom roster import.
 * All new accounts in one import batch share one random temporary password (returned once,
 * stored only as hashes) and must change it at first sign-in. Existing accounts are never modified.
 * Rows: { first_name, middle_name?, last_name, email, role?, student_number, section_id? }.
 * The browser parses CSV into these rows; the server validates every row again.
 */

require_once __DIR__ . '/auth.php';

/**
 * @param string[] $allowedRoles
 * @param int|null $roomId when given, every imported or existing student is enrolled (active) in this classroom
 * @return array{created: array, existing: array, skipped: array}
 */
function import_accounts(PDO $pdo, array $rows, array $allowedRoles, ?int $roomId = null): array
{
    $created = $existing = $skipped = [];
    $seen = [];
    $find = $pdo->prepare('SELECT user_id, role, email, student_number FROM users WHERE email = ? LIMIT 1');
    $batchTemporaryPassword = temporary_password();
    $enroll = $pdo->prepare("INSERT INTO enrollments (room_id, student_id, status, decided_at) VALUES (?, ?, 'active', NOW())
                             ON DUPLICATE KEY UPDATE decided_at = IF(status = 'pending', NOW(), decided_at), status = IF(status = 'pending', 'active', status)");
    foreach (array_values($rows) as $i => $u) {
        $rowNo = $i + 1;
        if (!is_array($u)) {
            $skipped[] = ['row' => $rowNo, 'email' => '', 'reason' => 'Row is not an object'];
            continue;
        }
        $email = strtolower(trim((string)($u['email'] ?? '')));
        $studentNumber = strtoupper(trim((string)($u['student_number'] ?? '')));
        $role = (string)($u['role'] ?? 'student');
        if (!in_array($role, $allowedRoles, true)) {
            $skipped[] = ['row' => $rowNo, 'email' => $email, 'reason' => "Role \"$role\" cannot be imported here"];
            continue;
        }
        if (isset($seen[$email])) {
            $skipped[] = ['row' => $rowNo, 'email' => $email, 'reason' => 'Duplicate email in the file'];
            continue;
        }
        $seen[$email] = true;
        if ($role === 'student' && !preg_match('/^[A-Z0-9-]{5,20}$/', $studentNumber)) {
            $skipped[] = ['row' => $rowNo, 'email' => $email, 'reason' => 'A valid Student ID is required'];
            continue;
        }
        $find->execute([$email]);
        $have = $find->fetch();
        if ($have) {
            if ($roomId !== null) {
                if ($have['role'] !== 'student') {
                    $skipped[] = ['row' => $rowNo, 'email' => $email, 'reason' => 'This email belongs to a non-student account'];
                    continue;
                }
                if (strcasecmp((string)$have['student_number'], $studentNumber) !== 0) {
                    $skipped[] = ['row' => $rowNo, 'email' => $email, 'reason' => 'This email is already linked to a different Student ID'];
                    continue;
                }
                $enroll->execute([$roomId, (int)$have['user_id']]);
            }
            $existing[] = ['row' => $rowNo, 'user_id' => (int)$have['user_id'], 'email' => $email];
            continue;
        }
        if ($role === 'student' && !email_domain_allowed($email)) {
            $skipped[] = ['row' => $rowNo, 'email' => $email, 'reason' => 'Not a school email address'];
            continue;
        }
        $temporary = $batchTemporaryPassword;
        try {
            $pdo->beginTransaction();
            $user = register_user([
                'first_name' => $u['first_name'] ?? '', 'middle_name' => $u['middle_name'] ?? null, 'last_name' => $u['last_name'] ?? '',
                'email' => $email, 'password' => $temporary, 'role' => $role, 'student_number' => $u['student_number'] ?? null,
                'section_id' => $u['section_id'] ?? null, 'is_verified' => true, 'temporary' => true,
            ], $pdo);
            if ($roomId !== null) {
                $enroll->execute([$roomId, $user['user_id']]);
            }
            $pdo->commit();
        } catch (InvalidArgumentException | RuntimeException | PDOException $e) {
            $pdo->inTransaction() && $pdo->rollBack();
            $dup = $e instanceof PDOException && (int)($e->errorInfo[1] ?? 0) === 1062;
            $skipped[] = ['row' => $rowNo, 'email' => $email, 'reason' => $dup ? 'Student number is already used' : ($e instanceof PDOException ? 'Invalid values' : $e->getMessage())];
            continue;
        }
        $created[] = ['row' => $rowNo, 'user_id' => $user['user_id'], 'email' => $email, 'first_name' => $user['first_name'], 'last_name' => $user['last_name'],
            'student_number' => $user['student_number'], 'role' => $role, 'temporary_password' => $temporary];
    }
    return ['created' => $created, 'existing' => $existing, 'skipped' => $skipped];
}
