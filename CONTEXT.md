# CodeRoom: Full Project Context

> Handoff file written 2026-10-30 from a planning chat with Claude. Any Claude instance (Claude Code, desktop, etc.) should read this first. It captures every decision made so far. Anything under "Open decisions" is NOT settled.

## 1. What the project is

A code management and auto-grading web system for programming classes.
- Professors create rooms; students join with a join code.
- Professors post programming challenges (C++, Python or Java) with test cases.
- Students write their answer in a **built-in code editor** (no file upload) and submit.
- The system auto-checks the code against the test cases; the professor can double check/review and change the score.
- Anti-cheating: copy/cut/paste blocked in the editor, and tab switches and attempts are counted.
- Student dashboard shows scores. Professor dashboard shows submissions waiting for review.
- Must run **offline in a school laboratory** (local network), and also have an **online demo** version.

Hard requirement from the user: **PHP with MySQL**.

## 2. Roles and access

One login for everyone (email + password). Roles live on the users table:
- `role`: `student` or `professor`
- `is_admin`: boolean (a professor can also be an admin)

| Who | role | is_admin | Can do |
| --- | --- | --- | --- |
| Student | student | false | Join rooms, open challenges, write and submit code, view own scores |
| Professor | professor | false | Create rooms, post challenges and test cases, review submissions of own rooms |
| Admin | professor | true | Everything a professor can, plus add professors, manage users |

Rules:
- Public sign up creates only students (`role=student`, `is_admin=false`).
- Only an admin can create a professor or set `is_admin`.
- The server reads role from the session on every request; never trust the browser.
- Only the professor who created a room can post challenges in it or review its submissions.
- Names: `first_name` required, `middle_name` OPTIONAL, `last_name` required.
- The first admin must be seeded directly in the database.

## 3. Database design (final ER diagram, Crow's Foot)

Nine tables. There are no separate student/professor tables; `created_by`, `student_id`, `reviewed_by` all store a `users.user_id`. The system (PHP code) checks the role before saving.

```mermaid
erDiagram
  USERS ||--o{ ROOMS : creates
  USERS ||--o{ ENROLLMENTS : joins
  ROOMS ||--o{ ENROLLMENTS : has
  ROOMS ||--o{ CHALLENGES : contains
  CHALLENGES ||--|{ TEST_CASES : has
  CHALLENGES ||--o{ SUBMISSIONS : receives
  USERS ||--o{ SUBMISSIONS : submits
  SUBMISSIONS ||--o{ ACTIVITY_LOGS : records
  SUBMISSIONS ||--o{ TEST_RESULTS : produces
  TEST_CASES ||--o{ TEST_RESULTS : checked_by
  SUBMISSIONS ||--o| REVIEWS : has
  USERS ||--o{ REVIEWS : writes
  USERS {
    int user_id PK
    string first_name
    string middle_name "optional"
    string last_name
    string email UK
    string password_hash
    string role "student or professor"
    boolean is_admin
  }
  ROOMS {
    int room_id PK
    int created_by FK
    string name
    string join_code UK
  }
  ENROLLMENTS {
    int enrollment_id PK
    int room_id FK
    int student_id FK
  }
  CHALLENGES {
    int challenge_id PK
    int room_id FK
    string title
    string description
    datetime deadline
  }
  TEST_CASES {
    int test_case_id PK
    int challenge_id FK
    string input
    string expected_output
  }
  SUBMISSIONS {
    int submission_id PK
    int challenge_id FK
    int student_id FK
    string code
    string status
    int final_score
    datetime submitted_at
  }
  ACTIVITY_LOGS {
    int log_id PK
    int submission_id FK
    string event_type
    int event_count
  }
  TEST_RESULTS {
    int result_id PK
    int submission_id FK
    int test_case_id FK
    boolean passed
  }
  REVIEWS {
    int review_id PK
    int submission_id FK
    int reviewed_by FK
    string feedback
  }
```

### Pending schema change (agreed in chat, NOT yet in the diagram)
- Add `CHALLENGES.language` (values: C++, Python, Java). **One language per challenge**, chosen by the professor. (The alternative, student picks language and stores `SUBMISSIONS.language`, was explained but not chosen.)

### Constraints to enforce when building the MySQL schema
- `users.email` unique; `rooms.join_code` unique (generate with `random_bytes`, check not already used).
- `enrollments (room_id, student_id)` unique.
- `submissions (challenge_id, student_id)` unique if only one attempt is allowed (undecided).
- `activity_logs (submission_id, event_type)` unique (one counter row per type per submission; `event_count` is incremented).
- `reviews.submission_id` unique (at most one review per submission).
- InnoDB tables with foreign keys. `role` as ENUM('student','professor'), `is_admin` TINYINT(1), `submissions.code` LONGTEXT.

### Field decisions history (so nobody re-adds them by mistake)
Removed during simplification: `join_code` was removed then RE-ADDED; `deadline` and `submitted_at` re-added; removed `status`/`created_at` on users, `max_score`, `points`, `is_hidden`, `runtime_ms`, `actual_output`, `auto_score`, `adjusted_score`, `file_path` (replaced by `code`). The Figma prototype still shows some of these (see section 8).

## 4. Core behaviours

### Student flow
1. Enter a room's join code, which creates an enrollment (only once per room).
2. See the room's challenges (title, deadline, status).
3. Opening a challenge creates a submission with status `in progress`.
4. Write code in the editor (autosave), press Submit, status becomes `submitted`, `submitted_at` saved.
5. Auto-check runs and shows pass/fail per test case and total score.

### Professor flow
- Create rooms (many allowed, each with a unique join code), post challenges with a deadline and test cases (at least one), see submissions, open the review screen.
- Review screen shows: code, per-test-case pass/fail, activity counts (tab switches, copy, cut, paste attempts), score box, feedback. Saving updates `final_score`.

### Auto-checking
1. Save code to a temp file in an isolated environment.
2. Compile (if the language needs it); a compile error scores zero and the message is shown.
3. For each test case: run with the input, compare output to `expected_output` exactly, save a `TEST_RESULTS` row.
4. `final_score` = percentage of test cases passed (4 of 5 = 80).
5. Run in a **sandbox (Docker)**: no network, time limit, memory limit, restricted user. Never run student code directly on the main server.

Per-language commands:
| Language | File | Compile | Run |
| --- | --- | --- | --- |
| C++ | main.cpp | `g++ main.cpp -o main` | `./main` |
| Python | main.py | none | `python3 main.py` |
| Java | Main.java | `javac Main.java` | `java Main` (class must be named `Main`; give a longer time limit) |

### Anti-cheating
- Editor blocks copy, cut, paste and right-click; JavaScript counts events and sends them to a PHP endpoint that increments `ACTIVITY_LOGS.event_count`.
- `event_type` values: `tab_switch`, `window_blur`, `paste_attempt`, `copy_attempt`, `cut_attempt`, `right_click` (right_click and window_blur are optional).
- Counts are signals for the professor, not automatic penalties. Browser-side checks can be bypassed (second device, etc.). Tell students activity is monitored.
- Offline lab has no internet, which also removes search/AI help.

### Dashboards (no table of their own; derived from `final_score`)
- Student: rooms joined, challenge status/score/feedback, averages, upcoming deadlines.
- Professor: rooms, student counts, submissions per challenge, average score, pending reviews, students with high activity counts.
- Admin: counts of students, professors, rooms; user list.

## 5. Tech decisions

- **PHP + MySQL** (required). PDO with prepared statements. `password_hash()` / `password_verify()`. PHP sessions storing `user_id`, `role`, `is_admin`.
- Write code compatible with **PHP 8.3** (shared hosts like ByetHost list 8.3; the dev machine has 8.5).
- Keep DB credentials in one `config.php`.
- **No external CDNs/fonts/online images** (must work offline). Use system fonts and inline icons.
- Languages graded: C++, Python, Java.

## 6. Hosting and infrastructure plan

### Recommended setup (decided in chat)
| Part | Use | Cost |
| --- | --- | --- |
| Lab server (real use) | The user's Linux computer or a lab PC: Apache/Nginx + PHP-FPM + MariaDB/MySQL + Docker | Free |
| Database | MySQL/MariaDB on the same machine as the app | Free |
| Grading | g++, Python, Java inside Docker containers | Free |
| Online demo | InfinityFree (pages + built-in MySQL); show grading from the lab machine | Free |
| Full online version (optional) | Azure for Students Linux VM | $100 student credit |
| Backups | weekly `mysqldump` to USB; optional Aiven free MySQL as offsite copy | Free |

### Facts learned about hosts (researched Oct 2026; verify before relying)
- **InfinityFree** (https://www.infinityfree.com): free plan has 5 GB disk, unlimited bandwidth, MySQL. The plan screenshot showed NO: cPanel, unlimited hits, PHP version selection, PHP mail(), remote MySQL, cron jobs, Python/Node. No compilers, so no auto-grading there. Hit limits could block the site for a busy class. Sign up only from the main site (lookalike subdomains exist).
- **Aiven free MySQL** (https://aiven.io/free-mysql-database): real MySQL, free forever, no card, 1 CPU / 1 GB RAM / 1 GB storage, single node, backups included, **powers off after inactivity**, docs-only support. Not needed for the demo; optional backup/offsite copy.
- **Supabase** is PostgreSQL, not MySQL, so it is NOT suitable.
- **Azure for Students**: $100 credit, no credit card, valid 12 months, renewable yearly while a student; Linux VMs available. The user was stuck on the email verification step (Microsoft verifyemail link returned "client does not have access rights"). Suggested fixes: request a new email, use incognito with blockers off, check school mail scanners, retry signup. WMSU acceptance unverified.
  - Approx VM cost running 24/7: B1s (1 GB) about $9.64/mo in Southeast Asia (credit lasts about 10 months); B1ms (2 GB) about $17-21/mo (about 5-6 months); B2s (4 GB) about $38.5/mo (about 2.6 months). 2 GB RAM is the practical minimum. Stop (deallocate) the VM when idle.
- **GitHub Student Pack**: DigitalOcean $200 credit ended after July 31, 2026. Azure and Heroku credits remain.
- **Oracle Always Free**: ARM limit cut to 2 OCPU / 12 GB in 2026, needs a card; not recommended here.
- **Cheap VPS fallback**: about $4-5/mo (Kamatera, Linode, Hetzner), choose 2 GB RAM.
- **Shared cPanel hosting** is fine for pages + database but cannot run the grader (no compilers, restricted `shell_exec`/`proc_open`, no isolation).

## 7. The user's machine (checked 2026-10-30, read-only version checks)

Linux (Omarchy), x86_64, 4 cores, 11 GB RAM (about 4.3 GB free at the time), 168 GB free disk.
Installed: PHP 8.5.12, MariaDB 13.0.2 (client; `mysql`/`mysqld` are deprecated aliases for `mariadb`/`mariadbd`), g++/gcc 16.2.1, Python 3.13.9, OpenJDK + javac 17.0.21, Node 20.20.2, Docker 29.9.2, git 2.56.0.
NOT checked: whether the MariaDB server is running, whether Apache/Nginx exists. Note: MariaDB is MySQL-compatible but is not literally MySQL. If the teacher requires real MySQL, install it or use the official MySQL Docker image.

## 8. UI prototype (Figma Make)

File: https://www.figma.com/make/4lAbeTZQbD94feUDM8MIyE/CodeRoom-Academic-Platform (React + TypeScript + Vite, mock data only; `src/App.tsx`). Claude could read its code but not edit it or take screenshots.

All 16 planned screens exist: sign in, sign up (students only), student dashboard / rooms / room page / editor / result, professor dashboard / rooms / room management / create challenge / submissions / review, admin overview / manage users / add professor. Role-based sidebars, "Prototype view" role switcher.

Known mismatches vs this design (fix prompts were given to the user to paste into Figma Make; completion NOT confirmed):
1. Create Room modal has a "Course code" field not in the schema.
2. Create Challenge says "saved as a draft"; should be "Post challenge" (no draft state).
3. Manage Users shows Status (Active/Inactive) and Joined date, which are not in the schema (either add `users.status` and `users.created_at` or remove).
4. Result/review screens show per-test runtime in ms (no `runtime_ms` field).
5. Students never see professor feedback (add to dashboard and result screen).
6. Empty-state component unused; validation minimal; "..." menu in Manage Users does nothing; editor line numbers fixed at 15.
Also requested (second prompt): language dropdown in Create Challenge, language label/badge and matching starter code in the editor, Java "class must be named Main" note, language column/filter in submissions, offline-safe assets (no CDN/fonts).

The prototype editor is a plain textarea. Real build should use a code editor component (e.g. CodeMirror/Monaco bundled locally for offline use).

## 9. Open decisions

- ~~One attempt per challenge or multiple?~~ One attempt (kept December 2026).
- Real MySQL vs MariaDB (check what the teacher requires).
- ~~Whether late submissions are blocked or marked late.~~ Accepted and marked late.
- Keep `users.status` / `created_at`? (Figma shows them.)
- Whether to build online sync between lab and online servers. Discussed: simplest is two independent deployments of the same app (no sync); syncing would need UUID ids, `updated_at`/`synced_at`, and conflict rules. Not decided; recommended to skip at first.
- Whether Azure verification succeeds.
- Whether the demo will be in person (laptop with XAMPP/local server is simplest) or hosted on InfinityFree.

## 10. Suggested next steps

1. Confirm MariaDB server is running; install Apache or Nginx + PHP-FPM.
2. Write the MySQL schema (`schema.sql`) from section 3 including `CHALLENGES.language` and the constraints.
3. Write the Docker-based grader runner (PHP calls it; per-language commands in section 4).
4. Build PHP pages: auth, role guards, rooms, challenges, editor + activity endpoint, submit + auto-check, review, dashboards, admin.
5. Confirm Figma Make fixes, then match the UI to the final schema.
6. Set up the InfinityFree demo; apply for Azure for Students and the GitHub Student Pack.

## 11. Preferences observed from the user

- Wants things kept simple; revised the design several times to simplify.
- Asked for the diagram in landscape orientation (left to right).
- Works on a phone sometimes (diagrams were checked on mobile).
- Student at WMSU working toward a capstone/class project; wants free options wherever possible.

## 12. Progress update (2026-10-30, evening)

**New requirement from the user's professor: MySQL Workbench must be used.**
- This overrides the earlier open decision about MariaDB: use a **real MySQL server** (not MariaDB) so Workbench works properly. Options: official `mysql` Docker image (Docker is installed) or the `mysql` package from the AUR. MariaDB is installed locally but Workbench support for it is limited.
- Plan: write `schema.sql` from section 3, import it into Workbench with File > Import > Reverse Engineer MySQL Create Script, set Model > Relationship Notation > Crow's Foot, and export the EER diagram for the professor. Or design in Workbench and Forward Engineer to SQL.

**Machine check (2026-10-30):** `mysql-workbench` is NOT installed. `mariadb`/`mysql` clients are installed (mariadb 13.0.2). The MariaDB server service is NOT running (`mariadb` and `mysqld` services inactive). No Docker containers exist yet. Apache/Nginx still unchecked.

**Figma Make prototype status (re-read from source today):**
Done from the first fix prompt:
- Create Room modal asks only for room name (join code auto-generated); Create Challenge uses "Post challenge" with a "challenge posted" message and validation (title, deadline, at least one test case with input and expected output); Manage Users "..." menu works (reset password, disable/enable, remove) and search with empty state works; test-case times removed; student dashboard has a Feedback column and the result screen has a "Professor feedback" card; sign-up validates email, password length and password match; editor line numbers follow the real line count.
Still open:
- The **language prompt was NOT applied**: everything is still C++ only (editor header "C++ / main.cpp / GNU C++17", sign-up text says "C++ challenges", no language dropdown in Create Challenge, no language badges, no Language column or filter in Submissions, review screen says C++, no Java "class must be named Main" note).
- Manage Users still shows Status and Joined (not in the schema) and the Role/Status filter dropdowns are not wired.
- Add Professor success text says "An invitation email has been prepared"; the offline lab cannot send email, so change it to tell the admin to hand over the temporary password. Its password placeholder says 12 characters while sign-up says 8.
- Leftover "CS 201" course-code labels in the student room header and review screen.
- Several empty states exist in code but cannot appear with the mock data.
- CSS and index.html were not checked for external fonts/CDN links (needed for offline use).

**Context handoff:** this file plus `CLAUDE.md` (points to this file) live in `~/Work/CodeRoom/`.

## 13. Progress update (2026-10-30, night)

Done:
- `db/schema.sql` written (MySQL 8, InnoDB, all 8 tables, `challenges.language` ENUM('C++','Python','Java'), all unique keys and FKs from section 3, CHECK that only professors can be admins, score 0-100). Decision taken: **one attempt per student per challenge** (`UNIQUE (challenge_id, student_id)` on submissions). Submission status ENUM: in_progress, submitted, graded, reviewed. NOT yet loaded into a server or tested.
- `docker-compose.yml` written (official `mysql:8.4`, bound to 127.0.0.1:3306, named volume `coderoom_mysql_data`, root password read from a git-ignored `.env` as `MYSQL_ROOT_PASSWORD`).
- `mysql-workbench` 8.0.47 is in the official Arch `extra` repo (`sudo pacman -S mysql-workbench`). Not installed: needs sudo.

Blocked / waiting on the user:
- `.env` with the MySQL root password does not exist yet. The agent was denied permission to create it (credential policy), so the user must create it themselves: `cd ~/Work/CodeRoom && echo "MYSQL_ROOT_PASSWORD=<choose one>" > .env && chmod 600 .env`, then `docker compose up -d`, then `docker exec -i coderoom-mysql mysql -uroot -p < db/schema.sql`.
- Install Workbench with sudo (command above), then connect: host 127.0.0.1, port 3306, user root, schema `coderoom`.

Next after that: in Workbench use Database > Reverse Engineer, set Model > Relationship Notation > Crow's Foot, export the EER diagram as PNG/PDF for the professor. Then seed first admin, then PHP auth.

## 14. Progress update (2026-10-30, 20:50)

- Real MySQL 8.4 is running in Docker (container `coderoom-mysql`, 127.0.0.1:3306, volume `coderoom_coderoom_mysql_data`). `db/schema.sql` is LOADED: 9 tables verified (activity_logs, challenges, enrollments, reviews, rooms, submissions, test_cases, test_results, users). Correction: the design has **nine** tables, not eight. The root password is a throwaway dev password in the git-ignored `.env`; change it before any lab/server deployment.
- Resetting the DB: `docker compose down -v && docker compose up -d`, wait about 25 seconds, then re-import `db/schema.sql` with `docker exec -i coderoom-mysql mysql -uroot -p < db/schema.sql`. The agent is blocked from running commands that use the DB password, so the user runs those.
- Still to do: install Workbench (`sudo pacman -S mysql-workbench`), reverse-engineer the EER diagram in Crow's Foot, seed the first admin, PHP + web server setup, Docker grader.

## 15. Progress update (2026-10-30, 21:00)

- MySQL Workbench 8.0.47 installed (`mysql-workbench`). The EER diagram export for the professor is still to be done by the user.
- PHP 8.5 has pdo_mysql, mysqli, mbstring, session, openssl. No Apache/Nginx; for development use the built-in server (`php -S 127.0.0.1:8000 -t public`). A real web server is only needed for the lab deployment.
- Scaffolding added: `config.php` (reads DB settings from git-ignored `.env`, password key `MYSQL_ROOT_PASSWORD`), `src/db.php` (PDO helper `db()`), `scripts/seed_admin.php` (interactive CLI that creates the first admin: role=professor, is_admin=1). Syntax-checked only; NOT yet run. The agent cannot run DB-credential commands, so the user runs `php scripts/seed_admin.php`.
- Next: auth (sign up students, login, sessions, role guards), then rooms, challenges, editor, grader.

## 16. Progress update (2026-10-30, 21:00, latest)

Status:
- First admin was seeded by the user with `php scripts/seed_admin.php` (user reported "done"; not independently verified, since the agent cannot run DB-credential commands).
- Workbench is installed; the user still needs to reverse-engineer the `coderoom` schema (Crow's Foot) and export the EER diagram for the professor.

Stack decisions made in chat (2026-10-30):
- The professor requires **PHP** (plus MySQL and MySQL Workbench). Backend = plain PHP 8.3-compatible code with PDO, as in section 5.
- **Vercel rejected**: it does not run PHP natively, cannot reach the lab MySQL, would force CORS and cross-origin session problems, and breaks the offline lab requirement. Frontend and API are served by ONE PHP server (no separate frontend host).
- **Laravel not chosen**: it fights the hand-designed schema (prefers its own migrations), adds a framework to learn on a deadline, and is harder to explain at the defense.
- **Recommended frontend (the user has not explicitly confirmed it): React + vanilla CSS** (reuse the Figma Make prototype, build with Vite, serve the built files from the PHP server, no CDNs), talking to a plain PHP JSON API. The alternative is server-rendered plain PHP pages with a little JavaScript (less work, but the Figma screens would be rebuilt by hand). Still unknown: whether the professor restricts frameworks or a JavaScript frontend for the frontend side. If the professor forbids a JS frontend, use the PHP-pages route.

Immediate next step: build the auth API in PHP: `/api/register` (students only), `/api/login`, `/api/logout`, `/api/me`, session handling (`user_id`, `role`, `is_admin`), role-guard helpers, and test them against the running database (the user runs any command that needs the DB password). Then rooms, challenges, editor + activity endpoint, submit + auto-check (Docker grader), review, dashboards, admin.

## 17. Progress update (2026-11-04)

- Project directory: `/home/devchan/Work/CodeRoom`. Where this file disagrees with sections 3, 12 and 13, the later sections win: the language column is already in `db/schema.sql`, the database is a real MySQL 8.4 in Docker and is loaded, and Workbench is installed.
- **Open question settled**: Tech stack confirmed on 2026-11-04:
  - **Backend**: Plain PHP (PDO, modern lightweight REST API router, native PHP sessions). Laravel not used to preserve exact 9-table schema alignment, ease defense explanations, and guarantee lightweight offline lab operations.
  - **Frontend**: React + Vite SPA (bundled into `public/dist/`, zero CDNs/fonts for full offline lab compatibility).
  - **Grader**: Docker sandboxed container runner via PHP `proc_open` (`--network none`, memory/CPU caps, 5s timeout).
  - **Deployment Model**: Independent instances for offline lab server and cloud demo; data persisted centrally in MySQL (not browser cache).

## 18. Roadmap & Immediate Implementation Steps

1. **Step 1: PHP Core & Auth API**
   - Single router `public/index.php` routing `/api/*` and serving static frontend assets.
   - Session & security helpers (`src/auth.php`, `src/response.php`).
   - Endpoints: `POST /api/register` (students only), `POST /api/login`, `POST /api/logout`, `GET /api/me`.
2. **Step 2: Room & Challenge Management**
   - Endpoints: `POST /api/rooms` (professor creates room, generates 6-char `join_code`).
   - `POST /api/rooms/join` (student enrolls via join code).
   - `GET /api/rooms` (list rooms based on student or professor role).
   - `POST /api/challenges` (create challenge + test cases, with language C++, Python, or Java).
3. **Step 3: Frontend Scaffolding (React + Vite)**
   - Initialize `frontend/` with Vite and port Figma Make prototype screens.
   - Enforce offline bundling: self-contained fonts, inline SVGs, zero CDN script links.
   - Configure proxy to PHP backend for development.
4. **Step 4: Editor & Anti-Cheating System**
   - Code editor with syntax highlighting and copy/cut/paste blocking.
   - Telemetry endpoint `POST /api/activity-log` tracking tab switches, blur, and paste attempts.
5. **Step 5: Docker Sandbox Auto-Grader**
   - Runner script `src/grader.php` evaluating code against test cases inside temporary Docker containers.
   - Result calculation and `TEST_RESULTS` / `SUBMISSIONS` storage.
6. **Step 6: Professor Review & Dashboards**
   - Review screen with test results, activity metrics, score adjustments, and feedback.
   - Student, Professor, and Admin dashboard endpoints.

## 19. Progress update (2026-11-06)

**Frontend UX & Academic Enhancements (Ported from coderoom reference):**
- **Academic Deadline Picker (`frontend/src/components/DeadlinePicker.jsx`)**:
  - Integrated custom deadline selector replacing raw `<input type="datetime-local">` in `Professor.jsx`.
  - Academic presets: *Tomorrow 11:59 PM*, *In 3 days (11:59 PM)*, *Friday 5:00 PM*, *Next Monday 11:59 PM*.
  - Standard cutoff time shortcuts: *11:59 PM* and *5:00 PM*.
  - Real-time relative countdown description (e.g., `Fri, Nov 14 at 11:59 PM (in 6 days)`).
  - Clear deadline action and custom date/time toggle mode.
- **Zero-Scroll Admin Logs (`frontend/src/screens/Admin.jsx`)**:
  - Replaced rigid 5-column table (`min-width: 680px`) with responsive 2-column layout:
    - Column 1: Actor badge, name, target, and activity description.
    - Column 2: Logged relative timestamp with clean top/right alignment.
- **Academic Term Context & Navigation (`frontend/src/App.jsx`)**:
  - Topbar interactive session capsule (`🟢 SY 2026-2027 · 1st Semester`) with inline "Switch" modal trigger and subtle vertical dividing border.
  - Sidebar persistent institutional anchor beneath the CodeRoom logo brand.
  - Profile card restored to clean 2-line structure (`Full Name` + `Role`).
- **Demo Mode Authentication (`frontend/src/screens/Auth.jsx`)**:
  - One-click sign-in demo accounts for Student (`student1@wmsu.edu.ph`), Professor (`prof@wmsu.edu.ph`), and Admin (`admin@wmsu.edu.ph`).
- **API & Fonts**:
  - Added `api.startChallenge` and `api.saveDraft` aliases to `frontend/src/api.js`.
  - Added `DM Sans` & `Newsreader` font definitions to `frontend/index.html`.
- **Build Verification**:
  - Built cleanly with Vite (`npm run build`) targeting `public/dist/`.

## 20. Progress update (2026-11-09) — Phase 1: Auth Hardening & Forgot Password

- **1.1 Authentication Hardening (`@wmsu.edu.ph` + 6-Digit OTP + Offline LAN Ready)**:
  - Added `UNIQUE KEY uq_users_student_number (student_number)` and verification/lockout columns (`is_verified`, `otp_code`, `otp_purpose`, `otp_expires_at`, `failed_login_attempts`, `locked_until`) in `db/schema.sql` and migrated via `scripts/migrate_phase1_auth.php`.
  - Historical implementation: enforced institutional email and Student ID with a 6-digit OTP on public registration. Public registration and email verification were later removed by the local-only policy in section 26.
  - Added session fixation protection (`session_regenerate_id(true)`), live DB status verification in `src/auth.php`, and 5-attempt brute-force lockout (`HTTP 429`).
  - Historical Phase 1 included a 1-click Admin email-verification override. That legacy override and all email-verification UI/routes were later removed under the local-only student-account policy documented in section 26.
- **1.2 Forgot & Reset Password Flow (historical)**:
  - Email OTP password recovery was previously implemented, then disabled for the local-only deployment. Current recovery is administrator-managed; authenticated password change remains available.
  - The `VerifyEmail` and `ForgotPassword` screens were removed from the current frontend.
- **Compact High-Density UI (`frontend/src/styles.css`)**:
  - Compacted topbar (`48px`), sidebar (`224px`), main canvas padding (`16px 20px`), cards, tables, and Student IDE height (`calc(100vh - 120px)`).

## 21. Security remediation update (2026-12-10) — Batch 2: Tenant & Account Isolation

- Room creation now derives `institution_id` from the authenticated account, not request input. Room metadata updates cannot transfer a room to another institution.
- Student room discovery, joining, room details, challenge access, challenge submission, and student dashboard aggregates/lists now enforce institution-scoped enrollment/access checks. Professor room lists, room operations, challenge operations, submission review/detail, telemetry, and dashboard aggregates are scoped to the owning institution as well as the professor account.
- Challenge dry-run and detail endpoints enforce professor room ownership; professor challenge creation also checks the room institution.
- Live monitor now verifies that the requesting professor owns the room (global admins retain their intended global access).
- Activity telemetry now verifies that students own the submission or professors manage its room; unrelated authenticated accounts are denied.
- Student room roster responses no longer expose classmates' email addresses or student numbers.
- Authentication now fails closed if the database cannot revalidate the account, rather than trusting cached session role/tenant data; missing institution IDs default to `0`, not institution `1`.
- Verification: Playwright E2E suite 4 passed, 2 intentionally skipped; added negative assertions confirming an un-enrolled student receives 403 for room details, challenge details, and challenge dry-run. The desktop professor/student workflow passed again after the final PHP changes (1 passed). Production Vite build passed; PHP syntax checks passed for `auth.php`, `room_routes.php`, `challenge_routes.php`, `submission_routes.php`, and `dashboard_routes.php`; `git diff --check` passed.
- Limitation: the QA suite still does not include a dedicated two-institution adversarial E2E test. Academic-term settings and section discovery still use shared global `system_settings` / room queries and need a tenant-scoped design. Tenant isolation therefore remains improved but not fully proven; global administrators intentionally retain cross-institution access.



## 22. Revamp (2026-12-13, branch `staging`)

Plan: `docs/REVAMP_PLAN.md`. Results and open points: `docs/REVAMP_REPORT.md`. Next session: `docs/HANDOFF.md`.
This section replaces anything above that disagrees with it (older UI descriptions, `DeadlinePicker`, `ConsoleTerminal`, `SubscriptionModal`, demo sign-in).

- **Schools:** a person belongs to the school that owns their email domain (`src/institutions.php`). Never fall back to a fixed id; that was the cause of "different institution" when joining.
- **Schema:** `scripts/migrate_phase10_institutions_posts.php` (also run by `./coderoom start`) adds `submissions.compile_error` and `room_posts`, and repairs old users and rooms. `db/schema.sql` matches.
- **Time:** PHP and MySQL sessions both use `APP_TIMEZONE` (default `Asia/Manila`). Before this, deadlines were compared in UTC.
- **Rubrics (`src/rubrics.php`):** criteria have ids and total 100. Test criteria are scored by the grader; the rest by the professor. Totals are always computed on the server. Status `graded` means tests ran and review is pending; `reviewed` is final, and averages use only `reviewed`.
- **Running code:** `POST /api/challenges/:id/run` (samples and own cases), `POST /api/code/run` (professor solution), `/api/terminal/:id` (interactive; a background PHP worker per run, polled by the browser).
- **Grader outage:** submitting returns 503 and does not use up the attempt.
- **Frontend:** hash URLs (`#/class/4/people`), styles in `styles/app.css` and `styles/workspace.css`, design rules in `DESIGN.md`.
- **Admin import:** new accounts without a password get a random one, downloaded once as CSV. Re-importing keeps existing passwords.
- **Offline switch:** `./coderoom start --switch <iface>` worked on a real switch before the safety fixes; the fixes (refuse internet card, restore address and firewall on stop, switch-only firewall rules) were merged into `main` on 2026-12-16. Re-check once on the switch with one student PC.

## 23. Follow-up audit (2026-12-13, branch `staging`)

Full results: `docs/FINAL_VERIFICATION.md`.

- **Admins** manage rooms, challenges and grades only inside their own school. `/api/admin/*` (users, schools) stays platform-wide.
- **Academic term** is stored per school (`term_mode:<id>` and so on in `system_settings`).
- **Demo accounts** are created only when missing. `php scripts/seed_demo_accounts.php --reset` resets them.
- **One-time codes:** 5 guesses, never logged. Offline, an admin resets passwords.
- **Rubrics:** criteria and points lock after the first submission.


## 24. Defense-readiness fixes (2026-12-13, branch `design-polish/selective-main`)

- **Account lifecycle:** `users.status` is persisted as `active` / `inactive`. Admins can deactivate and reactivate users from People management. Deactivated users cannot log in; existing sessions are invalidated on their next request. An administrator cannot deactivate their own account.
- **Administrative audit:** `admin_audit_logs.target_user_id` identifies the affected account. User status changes, profile edits, verification overrides, password resets, and deletions are recorded without storing password values. The target ID intentionally has no cascading foreign key so deletion history remains available.
- **Institution rules:** suspended institutions cannot create or authenticate accounts. `max_students` is enforced for student creation/import and reactivation; inactive students do not consume an active seat.
- **Grading history:** test cases cannot be changed after a submission is made, and challenges with submissions cannot be deleted. This protects historical test results and grades from being detached from their original assessment.
- **Schema reconciliation:** Phase 11 (`scripts/migrate_phase11_account_status_and_integrity.php`) adds account status and audit-target fields, restores the `users` / `rooms` institution foreign keys and indexes, and constrains `challenges.difficulty` to its supported enum. It is idempotent and runs during `coderoom start`; `--dry-run` reports pending changes.
- **Verification:** API integration suite 63/63; fresh-install/repeated-start suite 14/14; PHP syntax checks passed; frontend Vite production build passed. Existing database was backed up before Phase 11 was applied.
- **Legacy billing removal:** the unused `subscriptions` table (including its sample billing/license records) is removed by Phase 12 (`scripts/migrate_phase12_remove_subscriptions.php`). The migration is idempotent, supports `--dry-run`, and runs during `coderoom start`; a database backup was created before applying it. Institution records and the administrator's Schools management screen remain because they support account-domain and student-capacity rules, not subscriptions.
- **Deferred:** Additional lifecycle timestamps for users, rooms, enrollments, challenges, and reviews remain a future schema improvement.


## 25. Phase 13 schema/API finalization (2026-12-13, branch `design-polish/selective-main`)

This section supersedes the older institution/tenant, subscription, combined-admin/professor, and legacy academic-term descriptions in sections 2–24. The deployment is one local CodeRoom instance; there is no institutions table, institution_id, subscription model, or multi-tenant access boundary.

### Final product and access model
- CodeRoom is a local/LAN programming practical and assessment platform. Google Classroom remains the normal channel for ordinary assignments and learning materials.
- Roles are exactly `admin`, `professor`, and `student`.
- Admin manages accounts, programs, sections, and academic terms. Admin has no classroom, submission, or grade-content access.
- Professors own and manage only their own classrooms. Each classroom targets one section offering (section + academic term).
- Students self-register with a school email and a selected active section. Joining a class creates a pending enrollment; the professor approves or rejects it.
- Account status (`active`/`inactive`) is separate from enrollment status (`pending`/`active`/`rejected`/`removed`).
- Admin/professor-created and imported accounts receive a one-time temporary password and must change it at first sign-in. Only password hashes are stored.
- One submission/attempt per student per challenge. Automated and manual scores are stored separately as `auto_score` and `manual_score`, with `final_score` as their total.

### Phase 13 schema and migration
- `db/schema.sql` is the clean-install v13 schema: 17 tables, 0 views, 17 triggers, 20 foreign keys, 11 CHECK constraints, and 49 declared primary/unique/secondary key declarations.
- The schema contains programs, academic_terms, sections, section_offerings, and student_academic_records. It has no institutions table or institution_id columns.
- `scripts/install_schema.php` installs into an empty database and refuses to run against a non-empty schema.
- `scripts/migrate_phase13_academic_model.php` upgrades v12 to v13. It is irreversible: institution records and legacy columns are removed. Applying requires `--backup-confirmed`; make and retain a verified database backup first.
- `./coderoom start` backs up before applying a pending Phase 13 migration and stops if the backup is empty. Do not run the migration or startup upgrade against real data without a deliberate operator-approved backup and maintenance plan.

### API and frontend
- Public academic lookup: `GET /api/academic-structure`; signed-in term lookup: `GET /api/terms`.
- Admin endpoints manage programs, sections, terms, users, academic records, account status, verification and temporary-password resets.
- Classroom creation uses `section_id` and `term_id`; join requests are pending until professor approval. Professors can approve/reject/remove enrollments and import/export rosters.
- Removed legacy routes: `/api/academic-term`, `/api/institutions`, and `/api/admin/institutions*`.
- The React app now consumes the v13 academic/account/room shapes, supports forced temporary-password change, displays pending enrollment status, and displays automated/manual/final scores.
- The API contract is `docs/api/openapi.yaml`.
- Roster import/export is CSV-only by deliberate scope decision. XLSX is out of scope; do not add a parser or dependency.
- Both import forms (professor roster, admin batch import) have a **Download CSV Template** button with one fictional sample row (2026-12-14). `public/dist` is rebuilt with it.
- Class page actions sit with their content (2026-12-14): challenge import/export on the Challenges tab; student import, roster export and grade export on the Students tab. The class menu holds only Edit, Archive/Restore and Delete.
- Demo account selector (2026-12-14): `DEMO_LOGIN=true` in `.env` shows it on the sign-in form, only for a browser on the server computer using a localhost address (`GET /api/demo-accounts` reads `.demo-credentials.json`). Off by default; turn it off after the defense, and do not expose the Vite dev server to the LAN while it is on, because its proxy makes remote clients look local.
- Academic structure page (2026-12-14): terms first, then each program with its own sections grouped by year. Add forms open in place instead of being always visible.
- People page (2026-12-14): checkboxes select students and professors to deactivate or reactivate together (admins are excluded). CSV import and export are in the menu beside Add account; import opens in a dialog.
- Class cards: new classes get a random banner color, and Customize card has a custom color picker (light picks are darkened for contrast). Colors live in the browser `localStorage`, not the database (2026-12-14).

### Verification (2026-12-13)
- Schema tests: 80/80 passed.
- v12-to-v13 migration tests: 40/40 passed.
- API integration tests with the Docker grader: 93/93 passed.
- Fresh install and repeated-start tests: 16/16 passed.
- Legacy startup order (phases 10–12 then Phase 13 dry run on a v12 fixture): passed.
- PHP lint: 42 PHP files checked, no syntax errors.
- Frontend production build: passed.
- Playwright: 14 passed, 22 skipped (36 total across desktop/tablet/mobile projects); full workflow specs run once on desktop, while screen-fit checks run at all three sizes.
- OpenAPI YAML parse and `git diff --check`: passed.
- These tests use throwaway databases (`coderoom_schema_test_*`, `coderoom_schema_upgrade_*`, `coderoom_schema_clean_*`, `coderoom_test`, and `coderoom_install_test`). The real `coderoom` database was not used for these tests.
- Target lab/LAN acceptance and presentation rehearsal remain unperformed. CSV-only roster handling is the accepted scope; no XLSX work is pending.

## 26. Local-only student account policy (2026-12-14, branch `integration/figma-main-v13`)

The current deployment decision supersedes older notes about public registration, email OTP, cloud demos, or online/local account synchronization:

- CodeRoom is a **local-only LAN application** hosted by the professor/lab computer. Google Classroom remains separate for ordinary assignments and learning materials. There is no online CodeRoom account server and no account synchronization.
- Public `POST /api/register` is disabled (403). Students do not self-register.
- Professors create student accounts through their own classroom CSV roster import. Required columns: `first_name`, `last_name`, `email`, `student_number`; `middle_name` and `section_id` are optional.
- Every newly created student in one import batch receives the same randomly generated temporary password. The password is returned once, only its hash is stored, and each student must change it in the blocking first-login modal before accessing any classroom or assessment.
- Students sign in locally with Student ID or school email and their password. Normal login, programming, grading, and classroom use do not require internet or Gmail.
- Email OTP verification and email-based forgot/reset-password routes are disabled. Administrators handle local password resets; reset invalidates existing sessions and forces another password change.
- Admin creates/manages administrator and professor accounts and academic structure. Admin cannot create, edit, or delete student accounts. Admin retains global student account status and password-reset controls. Professors manage students within their own classrooms, including CSV roster import/export, enrollment approval/rejection, and removal.
- Roster import validates the Student ID and refuses to associate an existing email with a different Student ID. Existing accounts are not overwritten.
- No schema migration was needed; v13 `must_change_password` is reused.

### Verification after this policy change
- `php tests/schema_test.php`: **80 passed, 0 failed**.
- `php tests/migration_test.php`: **40 passed, 0 failed**.
- `TMPDIR=$HOME/Work/.cr_tmp/tmp php tests/api_test.php`: **97 passed, 0 failed**, including Docker grader workflows.
- `TMPDIR=$HOME/Work/.cr_tmp/tmp php tests/install_test.php`: **16 passed, 0 failed**.
- `TMPDIR=$HOME/Work/.cr_tmp/tmp npm run test:e2e --prefix frontend`: **15 passed, 24 skipped** (39 total; one worker). The professor CSV import, shared temporary password, Student ID login, forced password-change modal, and classroom access path passed on desktop. The expanded two-student batch-password case passed a targeted rerun (1/1). Tablet/mobile screen-fit checks passed; workflow suites are desktop-only.
- `npm run build --prefix frontend`: passed. Existing CodeMirror chunk-size and npm/Node version warnings remain.
- PHP lint: **42 files checked, 0 syntax errors**.
- OpenAPI 3.1 YAML parsed successfully: **56 paths**.
- `git diff --check`: passed.
- Tests use throwaway databases including `coderoom_test`; the real `coderoom` database was not modified. No schema migration, commit, push, or deployment was performed.
- Actual lab/LAN acceptance and academic-defense rehearsal remain outstanding.
