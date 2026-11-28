<?php
declare(strict_types=1);

/**
 * CodeRoom Integration Smoke Test Suite for Sandbox Auto-Grader
 * Usage: php scripts/test_grader.php
 */

require_once __DIR__ . '/../src/grader.php';

echo "==========================================================\n";
echo " CodeRoom Grader Engine & Sandbox Verification Suite\n";
echo "==========================================================\n\n";

$env = grader_check_environment();
echo "[*] Docker daemon reachable: " . ($env['docker_reachable'] ? "YES" : "NO") . "\n";
foreach ($env['images'] as $lang => $info) {
    echo "    - {$lang} ({$info['image']}): " . ($info['cached'] ? "CACHED" : "MISSING") . "\n";
}
echo "\n";

$passCount = 0;
$failCount = 0;

function assert_test(string $name, bool $condition, string $detail = ''): void {
    global $passCount, $failCount;
    if ($condition) {
        echo "  [PASS] {$name}\n";
        $passCount++;
    } else {
        echo "  [FAIL] {$name}" . ($detail ? " -- {$detail}" : "") . "\n";
        $failCount++;
    }
}

// 1. Static Hardcoding Detection Test
echo "--- 1. Static Analysis: Hardcode Detection ---\n";
$hardcodedCode = 'print("42")';
$testCases = [['input' => "21\n", 'expected_output' => "42\n"]];
$hcResult = grade_submission('python', $hardcodedCode, $testCases);
assert_test(
    "Hardcoded literal detection",
    isset($hcResult['hardcode_warning']) && $hcResult['hardcode_warning'] !== null,
    "Expected hardcode warning, got none"
);
assert_test(
    "Hardcoded code receives 0 points",
    $hcResult['final_score'] === 0,
    "Score was " . ($hcResult['final_score'] ?? 'null')
);

// 2. Language Normalization & Validation
echo "\n--- 2. Parameter Validation ---\n";
$unsupportedResult = grade_submission('ruby', 'puts 42', $testCases);
assert_test(
    "Rejects unsupported language",
    $unsupportedResult['status'] === 'error' && str_contains($unsupportedResult['error_message'], 'Unsupported language'),
    "Result: " . json_encode($unsupportedResult)
);

$emptyResult = grade_submission('python', '   ', $testCases);
assert_test(
    "Rejects empty code",
    $emptyResult['status'] === 'error' && str_contains($emptyResult['error_message'], 'no code to run'),
    "Result: " . json_encode($emptyResult)
);

// 3. Docker Sandbox Execution Tests (if docker is reachable)
if (!$env['docker_reachable']) {
    echo "\n[!] Docker daemon is not running or socket is inaccessible in this environment.\n";
    echo "    Skipping runtime container execution tests.\n";
} else {
    echo "\n--- 3. Container Execution: Python ---\n";
    if ($env['images']['python']['cached']) {
        $pyValid = "import sys\nnum = int(sys.stdin.read().strip())\nprint(num * 2)";
        $pyRes = grade_submission('python', $pyValid, $testCases);
        assert_test(
            "Python correct solution passes",
            ($pyRes['status'] ?? '') === 'graded' && ($pyRes['final_score'] ?? 0) === 100,
            "Score: " . ($pyRes['final_score'] ?? 'null') . ", Status: " . ($pyRes['status'] ?? 'null')
        );

        $pyTimeout = "import sys\nnum = int(sys.stdin.read().strip())\nwhile True:\n    pass";
        $pyTimeoutRes = grade_submission('python', $pyTimeout, $testCases);
        $firstTc = $pyTimeoutRes['results'][0]['status'] ?? '';
        assert_test(
            "Python infinite loop triggers timeout",
            $firstTc === 'timeout',
            "Expected timeout, got: {$firstTc}"
        );
    } else {
        echo "  [SKIP] python image missing\n";
    }

    echo "\n--- 4. Container Execution: C++ ---\n";
    if ($env['images']['cpp']['cached']) {
        $cppValid = "#include <iostream>\nint main() {\n    int n;\n    if (std::cin >> n) std::cout << (n * 2) << std::endl;\n    return 0;\n}";
        $cppRes = grade_submission('cpp', $cppValid, $testCases);
        assert_test(
            "C++ correct solution passes",
            ($cppRes['status'] ?? '') === 'graded' && ($cppRes['final_score'] ?? 0) === 100,
            "Score: " . ($cppRes['final_score'] ?? 'null') . ", Status: " . ($cppRes['status'] ?? 'null')
        );

        $cppBadSyntax = "#include <iostream>\nint main() { sintax_error(); }";
        $cppSyntaxRes = grade_submission('cpp', $cppBadSyntax, $testCases);
        assert_test(
            "C++ syntax error caught at compilation",
            ($cppSyntaxRes['status'] ?? '') === 'compile_error',
            "Status was: " . ($cppSyntaxRes['status'] ?? 'null')
        );
    } else {
        echo "  [SKIP] gcc image missing\n";
    }

    echo "\n--- 5. Container Execution: Java ---\n";
    if ($env['images']['java']['cached']) {
        $javaValid = "import java.util.Scanner;\npublic class Solution {\n    public static void main(String[] args) {\n        Scanner sc = new Scanner(System.in);\n        if (sc.hasNextInt()) System.out.println(sc.nextInt() * 2);\n    }\n}";
        $javaRes = grade_submission('java', $javaValid, $testCases);
        assert_test(
            "Java correct solution passes",
            ($javaRes['status'] ?? '') === 'graded' && ($javaRes['final_score'] ?? 0) === 100,
            "Score: " . ($javaRes['final_score'] ?? 'null') . ", Status: " . ($javaRes['status'] ?? 'null')
        );
    } else {
        echo "  [SKIP] java image missing\n";
    }
}

echo "\n==========================================================\n";
echo " Test Summary: {$passCount} passed, {$failCount} failed\n";
echo "==========================================================\n";

exit($failCount === 0 ? 0 : 1);
