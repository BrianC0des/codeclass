<?php
declare(strict_types=1);

require_once __DIR__ . '/../db.php';
require_once __DIR__ . '/../response.php';
require_once __DIR__ . '/../auth.php';
require_once __DIR__ . '/../challenge_access.php';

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
        $rjStmt = $pdo->prepare('SELECT COUNT(*) FROM enrollments e JOIN rooms r ON r.room_id = e.room_id WHERE e.student_id = ? AND e.status = "active"');
        $rjStmt->execute([$studentId]);
        $roomsJoined = (int)$rjStmt->fetchColumn();

        // Submissions count
        $subCountStmt = $pdo->prepare('SELECT COUNT(*) FROM submissions s JOIN challenges c ON c.challenge_id = s.challenge_id JOIN rooms r ON r.room_id = c.room_id WHERE s.student_id = ? AND s.status != "in_progress"');
        $subCountStmt->execute([$studentId]);
        $submitted = (int)$subCountStmt->fetchColumn();

        // Average score
        $avgStmt = $pdo->prepare('SELECT ROUND(AVG(s.final_score), 1) FROM submissions s JOIN challenges c ON c.challenge_id = s.challenge_id JOIN rooms r ON r.room_id = c.room_id WHERE s.student_id = ? AND s.status = "reviewed"');
        $avgStmt->execute([$studentId]);
        $avgScore = $avgStmt->fetchColumn();
        $averageScore = $avgScore !== null ? (float)$avgScore : null;

        // Challenges list
        $chalStmt = $pdo->prepare('
            SELECT 
                c.challenge_id,
                c.title,
                r.name AS room_name,
                c.language,
                c.deadline,
                c.starts_at,
                c.room_id,
                s.submission_id,
                s.status,
                s.final_score,
                rev.feedback
            FROM challenges c
            JOIN enrollments e ON c.room_id = e.room_id
            JOIN rooms r ON c.room_id = r.room_id
            LEFT JOIN submissions s ON c.challenge_id = s.challenge_id AND s.student_id = ?
            LEFT JOIN reviews rev ON s.submission_id = rev.submission_id
            WHERE e.student_id = ? AND e.status = "active" AND r.is_archived = 0
            ORDER BY c.deadline ASC
        ');
        $chalStmt->execute([$studentId, $studentId]);
        $challenges = $chalStmt->fetchAll();
        $now = date('Y-m-d H:i:s');
        $upcoming = count(array_filter(
            $challenges,
            static fn ($c) => $c['deadline'] > $now && in_array($c['status'], [null, 'in_progress'], true)
        ));

        json_response([
            'rooms_joined'  => $roomsJoined,
            'submitted'     => $submitted,
            'average_score' => $averageScore,
            'upcoming'      => $upcoming,
            'challenges'    => $challenges,
        ]);
        return true;
    }

    // Professor Dashboard (admins have no classroom dashboard)
    if ($user['role'] !== 'professor') {
        json_error('Forbidden. Administrators do not access classroom content.', 403);
    }
    $profId = $user['user_id'];

    // Room count
    $rStmt = $pdo->prepare('SELECT COUNT(*) FROM rooms WHERE professor_id = ?');
    $rStmt->execute([$profId]);
    $rooms = (int)$rStmt->fetchColumn();

    // Unique students enrolled
    $stuStmt = $pdo->prepare('
        SELECT COUNT(DISTINCT e.student_id)
        FROM enrollments e
        JOIN rooms r ON e.room_id = r.room_id
        WHERE r.professor_id = ?
    ');
    $stuStmt->execute([$profId]);
    $students = (int)$stuStmt->fetchColumn();

    // Submissions total
    $subStmt = $pdo->prepare('
        SELECT COUNT(*)
        FROM submissions s
        JOIN challenges c ON s.challenge_id = c.challenge_id
        JOIN rooms r ON c.room_id = r.room_id
        WHERE r.professor_id = ?
          AND s.status != "in_progress"
    ');
    $subStmt->execute([$profId]);
    $submissions = (int)$subStmt->fetchColumn();

    // Average score
    $avgStmt = $pdo->prepare('
        SELECT ROUND(AVG(s.final_score), 1)
        FROM submissions s
        JOIN challenges c ON s.challenge_id = c.challenge_id
        JOIN rooms r ON c.room_id = r.room_id
        WHERE r.professor_id = ?
          AND s.status = "reviewed"
    ');
    $avgStmt->execute([$profId]);
    $avg = $avgStmt->fetchColumn();
    $averageScore = $avg !== null ? (float)$avg : null;

    // Pending reviews count (status = graded)
    $pendCountStmt = $pdo->prepare('
        SELECT COUNT(*)
        FROM submissions s
        JOIN challenges c ON s.challenge_id = c.challenge_id
        JOIN rooms r ON c.room_id = r.room_id
        WHERE r.professor_id = ?
          AND s.status = "graded"
    ');
    $pendCountStmt->execute([$profId]);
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
        WHERE r.professor_id = ?
          AND s.status = "graded"
        ORDER BY s.submitted_at ASC
        LIMIT 10
    ');
    $pendListStmt->execute([$profId]);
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
        WHERE r.professor_id = ?
        GROUP BY s.submission_id, student_name, c.title
        HAVING event_total > 0
        ORDER BY event_total DESC
        LIMIT 10
    ');
    $highActStmt->execute([$profId]);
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
