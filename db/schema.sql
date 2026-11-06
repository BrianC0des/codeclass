-- CodeRoom schema (MySQL 8, InnoDB). Source of truth: CONTEXT.md section 3.
-- Decisions applied: one language per challenge; one attempt per student per challenge.

DROP DATABASE IF EXISTS coderoom;
CREATE DATABASE coderoom CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE coderoom;

CREATE TABLE users (
  user_id        INT UNSIGNED NOT NULL AUTO_INCREMENT,
  first_name     VARCHAR(60)  NOT NULL,
  middle_name    VARCHAR(60)  NULL,
  last_name      VARCHAR(60)  NOT NULL,
  email          VARCHAR(190) NOT NULL,
  password_hash  VARCHAR(255) NOT NULL,
  role           ENUM('student','professor') NOT NULL DEFAULT 'student',
  is_admin       TINYINT(1)   NOT NULL DEFAULT 0,
  student_number VARCHAR(30)  NULL,
  year_level     ENUM('1st Year','2nd Year','3rd Year','4th Year') NULL DEFAULT '2nd Year',
  section        VARCHAR(30)  NULL DEFAULT 'BSCS 2B',
  PRIMARY KEY (user_id),
  UNIQUE KEY uq_users_email (email),
  -- only professors may be admins
  CONSTRAINT chk_admin_is_professor CHECK (is_admin = 0 OR role = 'professor')
) ENGINE=InnoDB;

CREATE TABLE rooms (
  room_id     INT UNSIGNED NOT NULL AUTO_INCREMENT,
  created_by  INT UNSIGNED NOT NULL,
  name        VARCHAR(120) NOT NULL,
  join_code   VARCHAR(16)  NOT NULL,
  school_year VARCHAR(12)  NOT NULL DEFAULT '2026-2027',
  semester    ENUM('1st Semester','2nd Semester','Summer') NOT NULL DEFAULT '1st Semester',
  year_level  ENUM('1st Year','2nd Year','3rd Year','4th Year') NOT NULL DEFAULT '2nd Year',
  section     VARCHAR(30)  NOT NULL DEFAULT 'BSCS 2B',
  PRIMARY KEY (room_id),
  UNIQUE KEY uq_rooms_join_code (join_code),
  KEY idx_rooms_created_by (created_by),
  CONSTRAINT fk_rooms_creator FOREIGN KEY (created_by) REFERENCES users (user_id)
) ENGINE=InnoDB;

CREATE TABLE system_settings (
  setting_key   VARCHAR(50)  NOT NULL PRIMARY KEY,
  setting_value VARCHAR(255) NOT NULL,
  updated_at    TIMESTAMP    DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE enrollments (
  enrollment_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  room_id       INT UNSIGNED NOT NULL,
  student_id    INT UNSIGNED NOT NULL,
  PRIMARY KEY (enrollment_id),
  UNIQUE KEY uq_enrollment (room_id, student_id),
  KEY idx_enrollments_student (student_id),
  CONSTRAINT fk_enr_room    FOREIGN KEY (room_id)    REFERENCES rooms (room_id) ON DELETE CASCADE,
  CONSTRAINT fk_enr_student FOREIGN KEY (student_id) REFERENCES users (user_id)
) ENGINE=InnoDB;

CREATE TABLE challenges (
  challenge_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  room_id      INT UNSIGNED NOT NULL,
  title        VARCHAR(160) NOT NULL,
  description  TEXT         NOT NULL,
  language     ENUM('C++','Python','Java') NOT NULL,
  deadline     DATETIME     NOT NULL,
  PRIMARY KEY (challenge_id),
  KEY idx_challenges_room (room_id),
  CONSTRAINT fk_chal_room FOREIGN KEY (room_id) REFERENCES rooms (room_id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE test_cases (
  test_case_id    INT UNSIGNED NOT NULL AUTO_INCREMENT,
  challenge_id    INT UNSIGNED NOT NULL,
  input           TEXT NOT NULL,
  expected_output TEXT NOT NULL,
  PRIMARY KEY (test_case_id),
  KEY idx_tc_challenge (challenge_id),
  CONSTRAINT fk_tc_challenge FOREIGN KEY (challenge_id) REFERENCES challenges (challenge_id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE submissions (
  submission_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  challenge_id  INT UNSIGNED NOT NULL,
  student_id    INT UNSIGNED NOT NULL,
  code          LONGTEXT NOT NULL,
  status        ENUM('in_progress','submitted','graded','reviewed') NOT NULL DEFAULT 'in_progress',
  final_score   TINYINT UNSIGNED NULL,
  submitted_at  DATETIME NULL,
  PRIMARY KEY (submission_id),
  UNIQUE KEY uq_one_attempt (challenge_id, student_id),
  KEY idx_sub_student (student_id),
  CONSTRAINT chk_score_range CHECK (final_score IS NULL OR final_score BETWEEN 0 AND 100),
  CONSTRAINT fk_sub_challenge FOREIGN KEY (challenge_id) REFERENCES challenges (challenge_id) ON DELETE CASCADE,
  CONSTRAINT fk_sub_student   FOREIGN KEY (student_id)   REFERENCES users (user_id)
) ENGINE=InnoDB;

CREATE TABLE activity_logs (
  log_id        INT UNSIGNED NOT NULL AUTO_INCREMENT,
  submission_id INT UNSIGNED NOT NULL,
  event_type    ENUM('tab_switch','window_blur','paste_attempt','copy_attempt','cut_attempt','right_click') NOT NULL,
  event_count   INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (log_id),
  UNIQUE KEY uq_log_type (submission_id, event_type),
  CONSTRAINT fk_log_sub FOREIGN KEY (submission_id) REFERENCES submissions (submission_id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE test_results (
  result_id     INT UNSIGNED NOT NULL AUTO_INCREMENT,
  submission_id INT UNSIGNED NOT NULL,
  test_case_id  INT UNSIGNED NOT NULL,
  passed        TINYINT(1) NOT NULL,
  PRIMARY KEY (result_id),
  UNIQUE KEY uq_result (submission_id, test_case_id),
  KEY idx_res_tc (test_case_id),
  CONSTRAINT fk_res_sub FOREIGN KEY (submission_id) REFERENCES submissions (submission_id) ON DELETE CASCADE,
  CONSTRAINT fk_res_tc  FOREIGN KEY (test_case_id)  REFERENCES test_cases (test_case_id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE reviews (
  review_id     INT UNSIGNED NOT NULL AUTO_INCREMENT,
  submission_id INT UNSIGNED NOT NULL,
  reviewed_by   INT UNSIGNED NOT NULL,
  feedback      TEXT NULL,
  PRIMARY KEY (review_id),
  UNIQUE KEY uq_review_sub (submission_id),
  KEY idx_rev_user (reviewed_by),
  CONSTRAINT fk_rev_sub  FOREIGN KEY (submission_id) REFERENCES submissions (submission_id) ON DELETE CASCADE,
  CONSTRAINT fk_rev_user FOREIGN KEY (reviewed_by)   REFERENCES users (user_id)
) ENGINE=InnoDB;
