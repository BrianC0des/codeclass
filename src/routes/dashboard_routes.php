<?php
declare(strict_types=1);

require_once __DIR__ . '/../db.php';
require_once __DIR__ . '/../response.php';
require_once __DIR__ . '/../auth.php';

function handle_dashboard_routes(string $method, string $path): bool
{
    if ($method !== 'GET' || $path !== '/api/dashboard') {
        return false;
    }

    $user = require_auth();
    $pdo = db();

    // Student Dashboard
    if ($user['role'] === 'student') {
        $studentId = $user['user_id'];

        // Rooms joined
        $rjStmt = $pdo->prepare('SELECT COUNT(*) FROM enrollments e JOIN rooms r ON r.room_id = e.room_id WHERE e.student_id = ? AND r.institution_id = ?');
        $rjStmt->execute([$studentId, (int)($user['institution_id'] ?? 0)]);
        $roomsJoined = (int)$rjStmt->fetchColumn();

        // Submissions count
        $subCountStmt = $pdo->prepare('SELECT COUNT(*) FROM submissions s JOIN challenges c ON c.challenge_id = s.challenge_id JOIN rooms r ON r.room_id = c.room_id WHERE s.student_id = ? AND s.status != "in_progress" AND r.institution_id = ?');
        $subCountStmt->execute([$studentId, (int)($user['institution_id'] ?? 0)]);
        $submitted = (int)$subCountStmt->fetchColumn();

        // Average score
        $avgStmt = $pdo->prepare('SELECT ROUND(AVG(s.final_score), 1) FROM submissions s JOIN challenges c ON c.challenge_id = s.challenge_id JOIN rooms r ON r.room_id = c.room_id WHERE s.student_id = ? AND s.final_score IS NOT NULL AND r.institution_id = ?');
        $avgStmt->execute([$studentId, (int)($user['institution_id'] ?? 0)]);
        $avgScore = $avgStmt->fetchColumn();
        $averageScore = $avgScore !== null ? (float)$avgScore : null;

        // Upcoming challenges
        $upStmt = $pdo->prepare('
            SELECT COUNT(*)
            FROM challenges c
            JOIN enrollments e ON c.room_id = e.room_id
            JOIN rooms r ON r.room_id = c.room_id
            LEFT JOIN submissions s ON c.challenge_id = s.challenge_id AND s.student_id = ?
            WHERE e.student_id = ?
              AND r.institution_id = ?
              AND c.deadline > NOW()
              AND (s.submission_id IS NULL OR s.status = "in_progress")
        ');
        $upStmt->execute([$studentId, $studentId, (int)($user['institution_id'] ?? 0)]);
        $upcoming = (int)$upStmt->fetchColumn();

        // Challenges list
        $chalStmt = $pdo->prepare('
            SELECT 
                c.challenge_id,
                c.title,
                r.name AS room_name,
                c.deadline,
                s.submission_id,
                s.status,
                s.final_score,
                rev.feedback
            FROM challenges c
            JOIN enrollments e ON c.room_id = e.room_id
            JOIN rooms r ON c.room_id = r.room_id
            LEFT JOIN submissions s ON c.challenge_id = s.challenge_id AND s.student_id = ?
            LEFT JOIN reviews rev ON s.submission_id = rev.submission_id
            WHERE e.student_id = ? AND r.institution_id = ?
            ORDER BY c.deadline ASC
            LIMIT 20
        ');
        $chalStmt->execute([$studentId, $studentId, (int)($user['institution_id'] ?? 0)]);
        $challenges = $chalStmt->fetchAll();

        json_response([
            'rooms_joined'  => $roomsJoined,
            'submitted'     => $submitted,
            'average_score' => $averageScore,
            'upcoming'      => $upcoming,
            'challenges'    => $challenges,
        ]);
        return true;
    }

    // Professor Dashboard
    $profId = $user['user_id'];
    $isAdmin = !empty($user['is_admin']) ? 1 : 0;

    // Room count
    $rStmt = $pdo->prepare('SELECT COUNT(*) FROM rooms WHERE (created_by = ? AND institution_id = ?) OR ? = 1');
    $rStmt->execute([$profId, (int)($user['institution_id'] ?? 0), $isAdmin]);
    $rooms = (int)$rStmt->fetchColumn();

    // Unique students enrolled
    $stuStmt = $pdo->prepare('
        SELECT COUNT(DISTINCT e.student_id)
        FROM enrollments e
        JOIN rooms r ON e.room_id = r.room_id
        WHERE (r.created_by = ? AND r.institution_id = ?) OR ? = 1
    ');
    $stuStmt->execute([$profId, (int)($user['institution_id'] ?? 0), $isAdmin]);
    $students = (int)$stuStmt->fetchColumn();

    // Submissions total
    $subStmt = $pdo->prepare('
        SELECT COUNT(*)
        FROM submissions s
        JOIN challenges c ON s.challenge_id = c.challenge_id
        JOIN rooms r ON c.room_id = r.room_id
        WHERE ((r.created_by = ? AND r.institution_id = ?) OR ? = 1)
          AND s.status != "in_progress"
    ');
    $subStmt->execute([$profId, (int)($user['institution_id'] ?? 0), $isAdmin]);
    $submissions = (int)$subStmt->fetchColumn();

    // Average score
    $avgStmt = $pdo->prepare('
        SELECT ROUND(AVG(s.final_score), 1)
        FROM submissions s
        JOIN challenges c ON s.challenge_id = c.challenge_id
        JOIN rooms r ON c.room_id = r.room_id
        WHERE ((r.created_by = ? AND r.institution_id = ?) OR ? = 1)
          AND s.final_score IS NOT NULL
    ');
    $avgStmt->execute([$profId, (int)($user['institution_id'] ?? 0), $isAdmin]);
    $avg = $avgStmt->fetchColumn();
    $averageScore = $avg !== null ? (float)$avg : null;

    // Pending reviews count (status = graded)
    $pendCountStmt = $pdo->prepare('
        SELECT COUNT(*)
        FROM submissions s
        JOIN challenges c ON s.challenge_id = c.challenge_id
        JOIN rooms r ON c.room_id = r.room_id
        WHERE ((r.created_by = ? AND r.institution_id = ?) OR ? = 1)
          AND s.status = "graded"
    ');
    $pendCountStmt->execute([$profId, (int)($user['institution_id'] ?? 0), $isAdmin]);
    $pendingCount = (int)$pendCountStmt->fetchColumn();

    // Pending reviews list
    $pendListStmt = $pdo->prepare('
        SELECT 
            s.submission_id,
            CONCAT(u.first_name, " ", u.last_name) AS student_name,
            c.title AS challenge_title,
            s.submitted_at,
            s.final_score
        FROM submissions s
        JOIN challenges c ON s.challenge_id = c.challenge_id
        JOIN rooms r ON c.room_id = r.room_id
        JOIN users u ON s.student_id = u.user_id
        WHERE ((r.created_by = ? AND r.institution_id = ?) OR ? = 1)
          AND s.status = "graded"
        ORDER BY s.submitted_at ASC
        LIMIT 10
    ');
    $pendListStmt->execute([$profId, (int)($user['institution_id'] ?? 0), $isAdmin]);
    $pendingReviews = $pendListStmt->fetchAll();

    // High activity submissions
    $highActStmt = $pdo->prepare('
        SELECT 
            s.submission_id,
            CONCAT(u.first_name, " ", u.last_name) AS student_name,
            c.title AS challenge_title,
            SUM(al.event_count) AS event_total
        FROM activity_logs al
        JOIN submissions s ON al.submission_id = s.submission_id
        JOIN challenges c ON s.challenge_id = c.challenge_id
        JOIN rooms r ON c.room_id = r.room_id
        JOIN users u ON s.student_id = u.user_id
        WHERE ((r.created_by = ? AND r.institution_id = ?) OR ? = 1)
        GROUP BY s.submission_id, student_name, c.title
        HAVING event_total > 0
        ORDER BY event_total DESC
        LIMIT 10
    ');
    $highActStmt->execute([$profId, (int)($user['institution_id'] ?? 0), $isAdmin]);
    $highActivity = $highActStmt->fetchAll();

    json_response([
        'rooms'           => $rooms,
        'students'        => $students,
        'submissions'     => $submissions,
        'average_score'   => $averageScore,
        'pending_count'   => $pendingCount,
        'pending_reviews' => $pendingReviews,
        'high_activity'   => $highActivity,
    ]);
    return true;
}
