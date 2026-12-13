<?php
declare(strict_types=1);

require_once __DIR__ . '/grader.php';

/**
 * Rubric model. A rubric is a list of criteria that add up to 100 points:
 *   { id, criterion, description, max_points, is_auto, levels: [{ label, points }] }
 * - is_auto criteria are scored from the share of passed test cases.
 * - manual criteria are scored by the professor, usually by picking a level.
 * Scores are always stored and returned as { criterion id: points }.
 */

/** Gives every criterion a stable, unique id. Accepts rubrics saved by older versions. */
function rubric_normalize(array $raw): array
{
    $out = [];
    $used = [];
    foreach (array_values($raw) as $i => $c) {
        if (!is_array($c)) {
            continue;
        }
        $id = preg_replace('/[^A-Za-z0-9_-]/', '', (string)($c['id'] ?? '')) ?: 'c' . ($i + 1);
        while (isset($used[$id])) {
            $id .= '_' . ($i + 1);
        }
        $used[$id] = true;
        $max = max(0, min(100, (int)($c['max_points'] ?? 0)));
        $isAuto = filter_var($c['is_auto'] ?? false, FILTER_VALIDATE_BOOLEAN);
        $levels = [];
        if (!$isAuto && is_array($c['levels'] ?? null)) {
            foreach ($c['levels'] as $l) {
                $label = trim((string)($l['label'] ?? ''));
                if ($label !== '') {
                    $levels[] = ['label' => mb_substr($label, 0, 80), 'points' => max(0, min($max, (int)($l['points'] ?? 0)))];
                }
            }
            usort($levels, static fn ($a, $b) => $b['points'] <=> $a['points']);
        }
        $out[] = [
            'id'          => $id,
            'criterion'   => mb_substr(trim((string)($c['criterion'] ?? '')), 0, 120),
            'description' => mb_substr(trim((string)($c['description'] ?? '')), 0, 600),
            'max_points'  => $max,
            'is_auto'     => $isAuto,
            'levels'      => $levels,
        ];
    }
    return $out;
}

function rubric_decode(?string $json): array
{
    $decoded = $json !== null && trim($json) !== '' ? json_decode($json, true) : null;
    $rubric = is_array($decoded) ? rubric_normalize($decoded) : [];
    return $rubric !== [] ? $rubric : rubric_normalize(DEFAULT_CHALLENGE_RUBRIC);
}

/** Validates rubric input from the editor. Returns [rubric, error message or null]. */
function rubric_from_input(mixed $input): array
{
    if (is_string($input)) {
        $input = json_decode($input, true);
    }
    if ($input === null || $input === []) {
        return [rubric_normalize(DEFAULT_CHALLENGE_RUBRIC), null];
    }
    if (!is_array($input)) {
        return [[], 'The grading rubric is not valid.'];
    }
    $rubric = rubric_normalize($input);
    if (count($rubric) === 0 || count($rubric) > 12) {
        return [[], 'A rubric needs between 1 and 12 criteria.'];
    }
    foreach ($rubric as $c) {
        if ($c['criterion'] === '') {
            return [[], 'Every rubric criterion needs a name.'];
        }
        if ($c['max_points'] <= 0) {
            return [[], "Give \"{$c['criterion']}\" at least 1 point."];
        }
    }
    $total = array_sum(array_column($rubric, 'max_points'));
    if ($total !== 100) {
        return [[], "Rubric points must add up to 100. They currently add up to {$total}."];
    }
    return [$rubric, null];
}

/** Auto criteria scored from the pass ratio; manual criteria are left out until a professor grades them. */
function rubric_auto_scores(array $rubric, float $passRatio): array
{
    $scores = [];
    foreach ($rubric as $c) {
        if ($c['is_auto']) {
            $scores[$c['id']] = (int)round($c['max_points'] * $passRatio);
        }
    }
    return $scores;
}

/** Maps stored or submitted scores onto the rubric: keyed by id, clamped, unknown keys dropped. */
function rubric_clean_scores(array $rubric, mixed $scores): array
{
    if (!is_array($scores)) {
        return [];
    }
    $out = [];
    foreach ($rubric as $c) {
        // Older reviews were keyed by criterion name.
        $value = $scores[$c['id']] ?? $scores[$c['criterion']] ?? null;
        if (is_numeric($value)) {
            $out[$c['id']] = max(0, min($c['max_points'], (int)round((float)$value)));
        }
    }
    return $out;
}

/** Points that still need a professor. Zero once the submission is reviewed. */
function rubric_pending_points(array $rubric, string $status): int
{
    if ($status === 'reviewed') {
        return 0;
    }
    return array_sum(array_map(static fn ($c) => $c['is_auto'] ? 0 : $c['max_points'], $rubric));
}

/**
 * Splits criterion scores into [automatic points, manual points] (each 0-100).
 * Automatic = is_auto criteria scored from test results; manual = professor-scored criteria.
 */
function rubric_split(array $rubric, array $scores): array
{
    $auto = $manual = 0;
    foreach ($rubric as $c) {
        if (isset($scores[$c['id']])) {
            $c['is_auto'] ? $auto += (int)$scores[$c['id']] : $manual += (int)$scores[$c['id']];
        }
    }
    return [min(100, $auto), min(100, $manual)];
}
