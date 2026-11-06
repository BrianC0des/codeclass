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

function get_academic_term_config(PDO $pdo): array
{
    $stmt = $pdo->query('SELECT setting_key, setting_value FROM system_settings');
    $settings = $stmt->fetchAll(PDO::FETCH_KEY_PAIR);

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
    $secStmt = $pdo->query('SELECT DISTINCT section FROM rooms WHERE section IS NOT NULL AND section != ""');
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
