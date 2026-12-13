<?php
declare(strict_types=1);

require_once __DIR__ . '/db.php';

function compute_auto_term(): array
{
    $m = (int)date('n');
    $y = (int)date('Y');

    if ($m >= 8) {
        $sy = $y . '-' . ($y + 1);
        $sem = '1st Semester';
    } elseif ($m <= 5) {
        $sy = ($y - 1) . '-' . $y;
        $sem = '2nd Semester';
    } else {
        $sy = ($y - 1) . '-' . $y;
        $sem = 'Summer';
    }

    return ['school_year' => $sy, 'semester' => $sem];
}

function get_academic_term_config(PDO $pdo, ?int $institutionId = null): array
{
    $stmt = $pdo->query('SELECT setting_key, setting_value FROM system_settings');
    $settings = $stmt->fetchAll(PDO::FETCH_KEY_PAIR);
    // A school's own "key:id" setting wins over the shared default.
    foreach (['term_mode', 'school_year', 'semester'] as $key) {
        if ($institutionId !== null && isset($settings["$key:$institutionId"])) {
            $settings[$key] = $settings["$key:$institutionId"];
        }
    }

    $mode = $settings['term_mode'] ?? 'auto';
    $auto = compute_auto_term();

    if ($mode === 'auto') {
        $activeSY = $auto['school_year'];
        $activeSem = $auto['semester'];
    } else {
        $activeSY = $settings['school_year'] ?? $auto['school_year'];
        $activeSem = $settings['semester'] ?? $auto['semester'];
    }

    $currentYear = (int)date('Y');
    $years = [];
    for ($i = -2; $i <= 2; $i++) {
        $y = $currentYear + $i;
        $years[] = $y . '-' . ($y + 1);
    }

    // Get all sections currently in use in rooms, or defaults
    $secStmt = $pdo->prepare('SELECT DISTINCT section FROM rooms WHERE institution_id = ? AND section IS NOT NULL AND section != ""');
    $secStmt->execute([$institutionId ?? 0]);
    $usedSections = $secStmt->fetchAll(PDO::FETCH_COLUMN);
    $defaultSections = ['BSCS 1A', 'BSCS 1B', 'BSCS 2A', 'BSCS 2B', 'BSCS 3A', 'BSCS 3B', 'BSCS 4A', 'BSCS 4B'];
    $allSections = array_values(array_unique(array_merge($defaultSections, $usedSections)));

    return [
        'mode'                   => $mode,
        'active_school_year'     => $activeSY,
        'active_semester'        => $activeSem,
        'auto_school_year'       => $auto['school_year'],
        'auto_semester'          => $auto['semester'],
        'available_school_years' => $years,
        'available_semesters'    => ['1st Semester', '2nd Semester', 'Summer'],
        'available_year_levels'  => ['1st Year', '2nd Year', '3rd Year', '4th Year'],
        'available_sections'     => $allSections,
    ];
}

function save_academic_term(PDO $pdo, int $institutionId, string $mode, string $schoolYear, string $semester): void
{
    $upsert = $pdo->prepare('
        INSERT INTO system_settings (setting_key, setting_value) VALUES (?, ?)
        ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)
    ');
    foreach (['term_mode' => $mode, 'school_year' => $schoolYear, 'semester' => $semester] as $key => $value) {
        if ($value !== '') {
            $upsert->execute(["$key:$institutionId", mb_substr($value, 0, 20)]);
        }
    }
}
