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
        $rjStmt = $pdo->prepare('SELECT COUNT(*) FROM enrollments WHERE student_id = ?');
        $rjStmt->execute([$studentId]);
        $roomsJoined = (int)$rjStmt->fetchColumn();

        // Submissions count
        $subCountStmt = $pdo->prepare('SELECT COUNT(*) FROM submissions WHERE student_id = ? AND status != "in_progress"');
        $subCountStmt->execute([$studentId]);
        $submitted = (int)$subCountStmt->fetchColumn();

        // Average score
        $avgStmt = $pdo->prepare('SELECT ROUND(AVG(final_score), 1) FROM submissions WHERE student_id = ? AND final_score IS NOT NULL');
        $avgStmt->execute([$studentId]);
        $avgScore = $avgStmt->fetchColumn();
        $averageScore = $avgScore !== null ? (float)$avgScore : null;

        // Upcoming challenges
        $upStmt = $pdo->prepare('
            SELECT COUNT(*)
            FROM challenges c
            JOIN enrollments e ON c.room_id = e.room_id
            LEFT JOIN submissions s ON c.challenge_id = s.challenge_id AND s.student_id = ?
            WHERE e.student_id = ?
              AND c.deadline > NOW()
              AND (s.submission_id IS NULL OR s.status = "in_progress")
        ');
        $upStmt->execute([$studentId, $studentId]);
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
            WHERE e.student_id = ?
            ORDER BY c.deadline ASC
            LIMIT 20
        ');
        $chalStmt->execute([$studentId, $studentId]);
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
    $rStmt = $pdo->prepare('SELECT COUNT(*) FROM rooms WHERE created_by = ? OR ? = 1');
    $rStmt->execute([$profId, $isAdmin]);
    $rooms = (int)$rStmt->fetchColumn();

    // Unique students enrolled
    $stuStmt = $pdo->prepare('
        SELECT COUNT(DISTINCT e.student_id)
        FROM enrollments e
        JOIN rooms r ON e.room_id = r.room_id
        WHERE r.created_by = ? OR ? = 1
    ');
    $stuStmt->execute([$profId, $isAdmin]);
    $students = (int)$stuStmt->fetchColumn();

    // Submissions total
    $subStmt = $pdo->prepare('
        SELECT COUNT(*)
        FROM submissions s
        JOIN challenges c ON s.challenge_id = c.challenge_id
        JOIN rooms r ON c.room_id = r.room_id
        WHERE (r.created_by = ? OR ? = 1)
          AND s.status != "in_progress"
    ');
    $subStmt->execute([$profId, $isAdmin]);
    $submissions = (int)$subStmt->fetchColumn();

    // Average score
    $avgStmt = $pdo->prepare('
        SELECT ROUND(AVG(s.final_score), 1)
        FROM submissions s
        JOIN challenges c ON s.challenge_id = c.challenge_id
        JOIN rooms r ON c.room_id = r.room_id
        WHERE (r.created_by = ? OR ? = 1)
          AND s.final_score IS NOT NULL
    ');
    $avgStmt->execute([$profId, $isAdmin]);
    $avg = $avgStmt->fetchColumn();
    $averageScore = $avg !== null ? (float)$avg : null;

    // Pending reviews count (status = graded)
    $pendCountStmt = $pdo->prepare('
        SELECT COUNT(*)
        FROM submissions s
        JOIN challenges c ON s.challenge_id = c.challenge_id
        JOIN rooms r ON c.room_id = r.room_id
        WHERE (r.created_by = ? OR ? = 1)
          AND s.status = "graded"
    ');
    $pendCountStmt->execute([$profId, $isAdmin]);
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
        WHERE (r.created_by = ? OR ? = 1)
          AND s.status = "graded"
        ORDER BY s.submitted_at ASC
        LIMIT 10
    ');
    $pendListStmt->execute([$profId, $isAdmin]);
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
        WHERE (r.created_by = ? OR ? = 1)
        GROUP BY s.submission_id, student_name, c.title
        HAVING event_total > 0
        ORDER BY event_total DESC
        LIMIT 10
    ');
    $highActStmt->execute([$profId, $isAdmin]);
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
