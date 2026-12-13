-- CodeRoom clean-install schema (MySQL 8.0.16+ / 8.4, InnoDB, utf8mb4). Schema version 13.
--
-- Load ONLY into an empty, already-selected database:
--   mysql -u root -p coderoom < db/schema.sql
-- This file never drops or creates a database. Existing installations are upgraded with
-- scripts/migrate_phase13_academic_model.php instead (see docs/reports/SCHEMA_API_FINALIZATION_REPORT.md).
--
-- Role tags (student_role, professor_role) are stored generated constants used by composite FKs to
-- users (user_id, role), so a row can only point at an account of the right role.
-- Model: one local deployment (no institutions / tenants). Roles: admin, professor, student.
-- Academic structure: programs -> sections; academic_terms; section_offerings = section x term;
-- student_academic_records = a student's section for a term (history is kept, closed terms are frozen).
-- A classroom (table `rooms`) belongs to exactly one professor and targets one section offering.
-- Grading history is protected: assessment definitions lock once work is submitted and nothing that
-- holds submissions or grades can be deleted (FKs RESTRICT; classrooms are archived instead).

SET NAMES utf8mb4;

CREATE TABLE users (
  user_id               INT UNSIGNED NOT NULL AUTO_INCREMENT,
  first_name            VARCHAR(60)  NOT NULL,
  middle_name           VARCHAR(60)  NULL,
  last_name             VARCHAR(60)  NOT NULL,
  email                 VARCHAR(190) NOT NULL,
  password_hash         VARCHAR(255) NOT NULL,
  role                  VARCHAR(10)  NOT NULL DEFAULT 'student',
  status                ENUM('active','inactive') NOT NULL DEFAULT 'active',
  must_change_password  TINYINT(1)   NOT NULL DEFAULT 0,
  student_number        VARCHAR(30)  NULL,
  is_verified           TINYINT(1)   NOT NULL DEFAULT 0,
  otp_code              VARCHAR(255) NULL,
  otp_purpose           ENUM('verify_email','reset_password') NULL,
  otp_expires_at        DATETIME     NULL,
  failed_login_attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  locked_until          DATETIME     NULL,
  created_at            TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at            TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id),
  UNIQUE KEY uq_users_email (email),
  UNIQUE KEY uq_users_student_number (student_number),
  UNIQUE KEY uq_users_id_role (user_id, role),
  KEY idx_users_role_status (role, status),
  CONSTRAINT chk_users_role CHECK (role IN ('admin','professor','student')),
  CONSTRAINT chk_users_student_number CHECK (student_number IS NULL OR role = 'student')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE programs (
  program_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  code       VARCHAR(20)  NOT NULL,
  name       VARCHAR(160) NOT NULL,
  is_active  TINYINT(1)   NOT NULL DEFAULT 1,
  PRIMARY KEY (program_id),
  UNIQUE KEY uq_programs_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE academic_terms (
  term_id      INT UNSIGNED NOT NULL AUTO_INCREMENT,
  school_year  CHAR(9)      NOT NULL,
  semester     ENUM('1st Semester','2nd Semester','Summer') NOT NULL,
  status       ENUM('open','closed') NOT NULL DEFAULT 'open',
  is_current   TINYINT(1)   NOT NULL DEFAULT 0,
  -- NULL for every row except the current term, so the unique key allows only one current term.
  current_flag TINYINT(1) GENERATED ALWAYS AS (IF(is_current = 1, 1, NULL)) STORED,
  PRIMARY KEY (term_id),
  UNIQUE KEY uq_terms_year_sem (school_year, semester),
  UNIQUE KEY uq_terms_current (current_flag),
  CONSTRAINT chk_terms_school_year CHECK (school_year REGEXP '^[0-9]{4}-[0-9]{4}$'
    AND CAST(RIGHT(school_year, 4) AS UNSIGNED) = CAST(LEFT(school_year, 4) AS UNSIGNED) + 1),
  CONSTRAINT chk_terms_current_open CHECK (is_current = 0 OR status = 'open')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE sections (
  section_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  program_id INT UNSIGNED NOT NULL,
  year_level TINYINT UNSIGNED NOT NULL,
  name       VARCHAR(20)  NOT NULL,
  PRIMARY KEY (section_id),
  UNIQUE KEY uq_sections (program_id, year_level, name),
  CONSTRAINT chk_sections_year CHECK (year_level BETWEEN 1 AND 5),
  CONSTRAINT fk_sections_program FOREIGN KEY (program_id) REFERENCES programs (program_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE section_offerings (
  offering_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  section_id  INT UNSIGNED NOT NULL,
  term_id     INT UNSIGNED NOT NULL,
  PRIMARY KEY (offering_id),
  UNIQUE KEY uq_offerings (section_id, term_id),
  UNIQUE KEY uq_offerings_id_term (offering_id, term_id),
  KEY idx_offerings_term (term_id),
  CONSTRAINT fk_offerings_section FOREIGN KEY (section_id) REFERENCES sections (section_id) ON DELETE RESTRICT,
  CONSTRAINT fk_offerings_term    FOREIGN KEY (term_id)    REFERENCES academic_terms (term_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- A student's section for one term. One record per student per term; rows are history, never moved.
CREATE TABLE student_academic_records (
  record_id    INT UNSIGNED NOT NULL AUTO_INCREMENT,
  student_id   INT UNSIGNED NOT NULL,
  student_role VARCHAR(10) GENERATED ALWAYS AS ('student') STORED NOT NULL,
  offering_id  INT UNSIGNED NOT NULL,
  term_id      INT UNSIGNED NOT NULL,
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (record_id),
  UNIQUE KEY uq_records_student_term (student_id, term_id),
  KEY idx_records_offering (offering_id, term_id),
  CONSTRAINT fk_records_student  FOREIGN KEY (student_id, student_role) REFERENCES users (user_id, role) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_records_offering FOREIGN KEY (offering_id, term_id) REFERENCES section_offerings (offering_id, term_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Classrooms. Table name kept as `rooms` for API/backward compatibility.
CREATE TABLE rooms (
  room_id        INT UNSIGNED NOT NULL AUTO_INCREMENT,
  professor_id   INT UNSIGNED NOT NULL,
  professor_role VARCHAR(10) GENERATED ALWAYS AS ('professor') STORED NOT NULL,
  offering_id    INT UNSIGNED NOT NULL,
  name           VARCHAR(120) NOT NULL,
  subject_code   VARCHAR(40)  NOT NULL,
  join_code      VARCHAR(16)  NOT NULL,
  is_archived    TINYINT(1)   NOT NULL DEFAULT 0,
  archived_at    DATETIME     NULL,
  created_at     TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (room_id),
  UNIQUE KEY uq_rooms_join_code (join_code),
  KEY idx_rooms_professor (professor_id),
  KEY idx_rooms_offering (offering_id),
  CONSTRAINT chk_rooms_archived CHECK ((is_archived = 0 AND archived_at IS NULL) OR (is_archived = 1 AND archived_at IS NOT NULL)),
  CONSTRAINT fk_rooms_professor FOREIGN KEY (professor_id, professor_role) REFERENCES users (user_id, role) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_rooms_offering  FOREIGN KEY (offering_id) REFERENCES section_offerings (offering_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE enrollments (
  enrollment_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  room_id       INT UNSIGNED NOT NULL,
  student_id    INT UNSIGNED NOT NULL,
  student_role VARCHAR(10) GENERATED ALWAYS AS ('student') STORED NOT NULL,
  status        ENUM('pending','active','rejected','removed') NOT NULL DEFAULT 'pending',
  requested_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  decided_at    DATETIME     NULL,
  PRIMARY KEY (enrollment_id),
  UNIQUE KEY uq_enrollment (room_id, student_id),
  KEY idx_enrollments_student (student_id, status),
  CONSTRAINT fk_enr_room    FOREIGN KEY (room_id) REFERENCES rooms (room_id) ON DELETE RESTRICT,
  CONSTRAINT fk_enr_student FOREIGN KEY (student_id, student_role) REFERENCES users (user_id, role) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT chk_enr_decided CHECK (status = 'pending' OR decided_at IS NOT NULL)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE room_posts (
  post_id    INT UNSIGNED NOT NULL AUTO_INCREMENT,
  room_id    INT UNSIGNED NOT NULL,
  author_id  INT UNSIGNED NOT NULL,
  body       TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (post_id),
  KEY idx_posts_room (room_id, post_id),
  CONSTRAINT fk_post_room FOREIGN KEY (room_id)   REFERENCES rooms (room_id) ON DELETE CASCADE,
  CONSTRAINT fk_post_user FOREIGN KEY (author_id) REFERENCES users (user_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE challenges (
  challenge_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  room_id      INT UNSIGNED NOT NULL,
  title        VARCHAR(160) NOT NULL,
  description  TEXT         NOT NULL,
  language     ENUM('C++','Python','Java') NOT NULL,
  difficulty   ENUM('Easy','Medium','Hard') NOT NULL DEFAULT 'Medium',
  starter_code TEXT         NULL,
  -- Rubric: [{id, criterion, description, max_points, is_auto, levels}] totalling 100 (src/rubrics.php).
  rubrics_json JSON         NULL,
  starts_at    DATETIME     NULL,
  deadline     DATETIME     NOT NULL,
  created_at   TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (challenge_id),
  KEY idx_challenges_room (room_id),
  CONSTRAINT chk_chal_window CHECK (starts_at IS NULL OR starts_at < deadline),
  CONSTRAINT chk_chal_rubric CHECK (rubrics_json IS NULL OR JSON_TYPE(rubrics_json) = 'ARRAY'),
  CONSTRAINT fk_chal_room FOREIGN KEY (room_id) REFERENCES rooms (room_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE test_cases (
  test_case_id    INT UNSIGNED NOT NULL AUTO_INCREMENT,
  challenge_id    INT UNSIGNED NOT NULL,
  input           TEXT NOT NULL,
  expected_output TEXT NOT NULL,
  is_hidden       TINYINT(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (test_case_id),
  UNIQUE KEY uq_tc_id_challenge (test_case_id, challenge_id),
  KEY idx_tc_challenge (challenge_id),
  CONSTRAINT fk_tc_challenge FOREIGN KEY (challenge_id) REFERENCES challenges (challenge_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- One row per student per challenge (the one attempt). in_progress = autosaved draft.
-- Lifecycle: in_progress -> submitted -> graded -> reviewed (forward only, enforced by trigger).
-- auto_score = points from is_auto rubric criteria (test results); manual_score = professor points;
-- final_score = auto_score + manual_score once reviewed.
CREATE TABLE submissions (
  submission_id      INT UNSIGNED NOT NULL AUTO_INCREMENT,
  challenge_id       INT UNSIGNED NOT NULL,
  student_id         INT UNSIGNED NOT NULL,
  student_role VARCHAR(10) GENERATED ALWAYS AS ('student') STORED NOT NULL,
  code               LONGTEXT NOT NULL,
  status             ENUM('in_progress','submitted','graded','reviewed') NOT NULL DEFAULT 'in_progress',
  auto_score         TINYINT UNSIGNED NULL,
  manual_score       TINYINT UNSIGNED NULL,
  final_score        TINYINT UNSIGNED NULL,
  rubric_scores_json JSON NULL,
  compile_error      TEXT NULL,
  created_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  submitted_at       DATETIME NULL,
  PRIMARY KEY (submission_id),
  UNIQUE KEY uq_one_attempt (challenge_id, student_id),
  UNIQUE KEY uq_sub_id_challenge (submission_id, challenge_id),
  KEY idx_sub_student (student_id),
  CONSTRAINT chk_sub_scores CHECK ((auto_score IS NULL OR auto_score <= 100) AND (manual_score IS NULL OR manual_score <= 100)
    AND (final_score IS NULL OR final_score <= 100)),
  CONSTRAINT chk_sub_lifecycle CHECK (
    (status = 'in_progress' AND submitted_at IS NULL AND final_score IS NULL)
    OR (status IN ('submitted','graded') AND submitted_at IS NOT NULL)
    OR (status = 'reviewed' AND submitted_at IS NOT NULL AND final_score IS NOT NULL)),
  CONSTRAINT fk_sub_challenge FOREIGN KEY (challenge_id) REFERENCES challenges (challenge_id) ON DELETE RESTRICT,
  CONSTRAINT fk_sub_student   FOREIGN KEY (student_id, student_role) REFERENCES users (user_id, role) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE activity_logs (
  log_id        INT UNSIGNED NOT NULL AUTO_INCREMENT,
  submission_id INT UNSIGNED NOT NULL,
  event_type    ENUM('tab_switch','window_blur','paste_attempt','copy_attempt','cut_attempt','right_click') NOT NULL,
  event_count   INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (log_id),
  UNIQUE KEY uq_log_type (submission_id, event_type),
  CONSTRAINT fk_log_sub FOREIGN KEY (submission_id) REFERENCES submissions (submission_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- challenge_id is carried so both composite FKs force the submission and the test case to belong
-- to the same challenge.
CREATE TABLE test_results (
  result_id     INT UNSIGNED NOT NULL AUTO_INCREMENT,
  submission_id INT UNSIGNED NOT NULL,
  test_case_id  INT UNSIGNED NOT NULL,
  challenge_id  INT UNSIGNED NOT NULL,
  passed        TINYINT(1) NOT NULL,
  PRIMARY KEY (result_id),
  UNIQUE KEY uq_result (submission_id, test_case_id),
  KEY idx_res_tc (test_case_id, challenge_id),
  KEY idx_res_sub (submission_id, challenge_id),
  CONSTRAINT fk_res_sub FOREIGN KEY (submission_id, challenge_id) REFERENCES submissions (submission_id, challenge_id) ON DELETE RESTRICT,
  CONSTRAINT fk_res_tc  FOREIGN KEY (test_case_id, challenge_id)  REFERENCES test_cases (test_case_id, challenge_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE reviews (
  review_id     INT UNSIGNED NOT NULL AUTO_INCREMENT,
  submission_id INT UNSIGNED NOT NULL,
  reviewed_by   INT UNSIGNED NOT NULL,
  feedback      TEXT NULL,
  reviewed_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (review_id),
  UNIQUE KEY uq_review_sub (submission_id),
  KEY idx_rev_user (reviewed_by),
  CONSTRAINT fk_rev_sub  FOREIGN KEY (submission_id) REFERENCES submissions (submission_id) ON DELETE RESTRICT,
  CONSTRAINT fk_rev_user FOREIGN KEY (reviewed_by)   REFERENCES users (user_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE system_settings (
  setting_key   VARCHAR(50)  NOT NULL PRIMARY KEY,
  setting_value VARCHAR(255) NOT NULL,
  updated_at    TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- target_user_id deliberately has no FK so the history survives account deletion.
CREATE TABLE admin_audit_logs (
  log_id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  admin_id       INT UNSIGNED NOT NULL,
  target_user_id INT UNSIGNED NULL,
  action         VARCHAR(80) NOT NULL,
  details        TEXT NULL,
  created_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (log_id),
  KEY idx_audit_admin (admin_id),
  KEY idx_audit_target_user (target_user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------------------------
-- Triggers (integrity rules that FKs/CHECKs cannot express). Each raises SQLSTATE 45000.
-- ---------------------------------------------------------------------------------------------

-- Closed terms are history: no new or changed records for them.
CREATE TRIGGER trg_records_bi BEFORE INSERT ON student_academic_records FOR EACH ROW
BEGIN
  IF (SELECT status FROM academic_terms WHERE term_id = NEW.term_id) = 'closed' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'academic term is closed';
  END IF;
END;

CREATE TRIGGER trg_records_bu BEFORE UPDATE ON student_academic_records FOR EACH ROW
BEGIN
  IF (SELECT status FROM academic_terms WHERE term_id = OLD.term_id) = 'closed'
     OR (SELECT status FROM academic_terms WHERE term_id = NEW.term_id) = 'closed' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'academic term is closed';
  END IF;
END;

CREATE TRIGGER trg_records_bd BEFORE DELETE ON student_academic_records FOR EACH ROW
BEGIN
  IF (SELECT status FROM academic_terms WHERE term_id = OLD.term_id) = 'closed' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'academic term is closed';
  END IF;
END;

-- A closed term cannot be reopened.
CREATE TRIGGER trg_terms_bu BEFORE UPDATE ON academic_terms FOR EACH ROW
BEGIN
  IF OLD.status = 'closed' AND (NEW.status <> 'closed' OR NEW.school_year <> OLD.school_year OR NEW.semester <> OLD.semester) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'closed academic terms are read-only';
  END IF;
END;

-- A classroom's owner and target offering are fixed once students or challenges exist.
CREATE TRIGGER trg_rooms_bu BEFORE UPDATE ON rooms FOR EACH ROW
BEGIN
  IF NEW.professor_id <> OLD.professor_id THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'classroom owner cannot change';
  END IF;
  IF NEW.offering_id <> OLD.offering_id
     AND (EXISTS (SELECT 1 FROM enrollments WHERE room_id = OLD.room_id)
          OR EXISTS (SELECT 1 FROM challenges WHERE room_id = OLD.room_id)) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'classroom section cannot change after students or challenges exist';
  END IF;
END;

-- Enrollment transitions: pending -> active|rejected; active -> removed (disabled); removed -> pending is used atomically when a professor re-enables a student, while rejected -> pending permits re-request.
CREATE TRIGGER trg_enr_bu BEFORE UPDATE ON enrollments FOR EACH ROW
BEGIN
  IF NEW.room_id <> OLD.room_id OR NEW.student_id <> OLD.student_id THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'enrollment identity is immutable';
  END IF;
  IF NEW.status <> OLD.status AND NOT (
       (OLD.status = 'pending' AND NEW.status IN ('active','rejected'))
    OR (OLD.status = 'active' AND NEW.status = 'removed')
    OR (OLD.status IN ('rejected','removed') AND NEW.status = 'pending')) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'invalid enrollment status transition';
  END IF;
END;

-- Language and the rubric's criteria, points and auto/manual split are locked once anyone has submitted
-- (criterion wording may still be corrected).
CREATE TRIGGER trg_chal_bu BEFORE UPDATE ON challenges FOR EACH ROW
BEGIN
  IF NEW.room_id <> OLD.room_id THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'challenge cannot move between classrooms';
  END IF;
  IF EXISTS (SELECT 1 FROM submissions WHERE challenge_id = OLD.challenge_id AND status <> 'in_progress')
     AND (NEW.language <> OLD.language
          OR NOT (JSON_EXTRACT(NEW.rubrics_json, '$[*].id') <=> JSON_EXTRACT(OLD.rubrics_json, '$[*].id'))
          OR NOT (JSON_EXTRACT(NEW.rubrics_json, '$[*].max_points') <=> JSON_EXTRACT(OLD.rubrics_json, '$[*].max_points'))
          OR NOT (JSON_EXTRACT(NEW.rubrics_json, '$[*].is_auto') <=> JSON_EXTRACT(OLD.rubrics_json, '$[*].is_auto'))) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'challenge language and rubric are locked after submissions';
  END IF;
END;

CREATE TRIGGER trg_tc_bi BEFORE INSERT ON test_cases FOR EACH ROW
BEGIN
  IF EXISTS (SELECT 1 FROM submissions WHERE challenge_id = NEW.challenge_id AND status <> 'in_progress') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'test cases are locked after submissions';
  END IF;
END;

CREATE TRIGGER trg_tc_bu BEFORE UPDATE ON test_cases FOR EACH ROW
BEGIN
  IF EXISTS (SELECT 1 FROM submissions WHERE challenge_id = OLD.challenge_id AND status <> 'in_progress') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'test cases are locked after submissions';
  END IF;
END;

CREATE TRIGGER trg_tc_bd BEFORE DELETE ON test_cases FOR EACH ROW
BEGIN
  IF EXISTS (SELECT 1 FROM submissions WHERE challenge_id = OLD.challenge_id AND status <> 'in_progress') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'test cases are locked after submissions';
  END IF;
END;

-- A submission row can be created only by an actively enrolled student.
CREATE TRIGGER trg_sub_bi BEFORE INSERT ON submissions FOR EACH ROW
BEGIN
  IF NOT EXISTS (SELECT 1 FROM challenges c JOIN enrollments e ON e.room_id = c.room_id
                 WHERE c.challenge_id = NEW.challenge_id AND e.student_id = NEW.student_id AND e.status = 'active') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'student is not actively enrolled in this classroom';
  END IF;
  IF NEW.status <> 'in_progress' AND NEW.status <> 'submitted' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'new submissions start as draft or submitted';
  END IF;
END;

-- Forward-only lifecycle; code is frozen once submitted; identity never changes.
CREATE TRIGGER trg_sub_bu BEFORE UPDATE ON submissions FOR EACH ROW
BEGIN
  IF NEW.challenge_id <> OLD.challenge_id OR NEW.student_id <> OLD.student_id THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'submission identity is immutable';
  END IF;
  IF NEW.status <> OLD.status AND NOT (
       (OLD.status = 'in_progress' AND NEW.status = 'submitted')
    OR (OLD.status = 'submitted'   AND NEW.status IN ('graded','reviewed'))
    OR (OLD.status = 'graded'      AND NEW.status = 'reviewed')) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'invalid submission status transition';
  END IF;
  IF OLD.status <> 'in_progress' AND (NEW.code <> OLD.code OR NOT (NEW.submitted_at <=> OLD.submitted_at)) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'submitted code is final';
  END IF;
END;

-- Only the professor who owns the classroom may review its submissions; drafts cannot be reviewed.
CREATE TRIGGER trg_rev_bi BEFORE INSERT ON reviews FOR EACH ROW
BEGIN
  IF NOT EXISTS (SELECT 1 FROM submissions s JOIN challenges c ON c.challenge_id = s.challenge_id
                 JOIN rooms r ON r.room_id = c.room_id
                 WHERE s.submission_id = NEW.submission_id AND r.professor_id = NEW.reviewed_by
                   AND s.status <> 'in_progress') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'only the classroom professor can review a submitted attempt';
  END IF;
END;

CREATE TRIGGER trg_rev_bu BEFORE UPDATE ON reviews FOR EACH ROW
BEGIN
  IF NEW.submission_id <> OLD.submission_id OR NOT EXISTS (
       SELECT 1 FROM submissions s JOIN challenges c ON c.challenge_id = s.challenge_id
       JOIN rooms r ON r.room_id = c.room_id
       WHERE s.submission_id = NEW.submission_id AND r.professor_id = NEW.reviewed_by) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'only the classroom professor can review a submitted attempt';
  END IF;
END;

-- Posts are written by the classroom professor.
CREATE TRIGGER trg_post_bi BEFORE INSERT ON room_posts FOR EACH ROW
BEGIN
  IF NOT EXISTS (SELECT 1 FROM rooms WHERE room_id = NEW.room_id AND professor_id = NEW.author_id) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'only the classroom professor can post';
  END IF;
END;

-- A classroom with submissions is history: archive it instead of deleting it.
CREATE TRIGGER trg_rooms_bd BEFORE DELETE ON rooms FOR EACH ROW
BEGIN
  IF EXISTS (SELECT 1 FROM challenges WHERE room_id = OLD.room_id) OR EXISTS (SELECT 1 FROM enrollments WHERE room_id = OLD.room_id AND status = 'active') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'classroom has challenges or students; archive it instead';
  END IF;
END;

-- The last active admin cannot be deleted. (Role changes of accounts with history are blocked by the composite FKs.)
CREATE TRIGGER trg_users_bd BEFORE DELETE ON users FOR EACH ROW
BEGIN
  IF OLD.role = 'admin' AND (SELECT COUNT(*) FROM users WHERE role = 'admin' AND status = 'active' AND user_id <> OLD.user_id) = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'the last active admin cannot be deleted';
  END IF;
END;

INSERT INTO system_settings (setting_key, setting_value) VALUES ('schema_version', '13');
