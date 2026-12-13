# CodeRoom Schema and API Finalization Report

Date: 2026-12-13
Repository: `/home/devchan/Work/CodeRoom`
Branch: `design-polish/selective-main`

## 1. Executive result

- **Status: local implementation and automated verification complete; target LAN acceptance remains pending.**
- Phase 13 schema, backend, frontend integration, CSV roster workflows, and OpenAPI documentation are present.
- Backend suites, frontend production build, and the current Playwright suite pass at the results recorded below.
- Feature scope is frozen for academic defense. CSV is the supported roster import/export format; XLSX is intentionally out of scope.
- No deployment, live database migration, or target LAN/lab acceptance was performed.

## 2. Repository and initial state

- Repository root: `/home/devchan/Work/CodeRoom`.
- Branch: `design-polish/selective-main`.
- Initial worktree was already dirty, with tracked edits/deletions and untracked handoff, migration, test, and smoke-test files. The initial changes were preserved; no reset, clean, checkout, revert, commit, push, or deploy was performed.
- `scripts/.tmp_demo_login_smoke.php` remains present.
- `src/institutions.php` and `src/term.php` are removed from the repository and were moved outside it to `~/Work/.cr_tmp/removed_from_repo/` according to the handoff.
- No command was run against the real `coderoom` database.

## 3. Requirements and decisions

Implemented:
- One local CodeRoom deployment; no institutions table, institution_id columns, subscriptions, or multi-tenant access model.
- Roles are `admin`, `professor`, and `student`.
- Admin manages accounts and academic structure only. Backend denies admin access to classrooms, submissions, and grade content.
- Professors own their classrooms. Each classroom references one section offering (section + academic term).
- Students self-register with an active section and request classroom enrollment by join code. Enrollment starts pending; the professor can approve or reject.
- Account status is independent of enrollment status.
- Created/imported accounts receive one-time temporary credentials and must change the password at first login.
- One submission per student per challenge. Automated and manual scores are stored separately and combined into final_score.
- Historical academic and assessment data is protected by constraints and triggers.

Outstanding verification (not feature gaps):
- Actual lab/LAN acceptance and offline-switch testing remain unperformed.
- Presentation rehearsal remains to be completed.
- MySQL server version was not recorded in the test output.

## 4. Final database schema

Clean-install schema: `db/schema.sql`, schema version 13.

| Object | Count |
|---|---:|
| Tables | 17 |
| Views | 0 |
| Triggers | 17 |
| Foreign keys | 20 |
| CHECK constraints | 11 |
| Declared primary/unique/secondary key declarations | 49 |

The 17 tables are:
`users`, `programs`, `academic_terms`, `sections`, `section_offerings`, `student_academic_records`, `rooms`, `enrollments`, `room_posts`, `challenges`, `test_cases`, `submissions`, `activity_logs`, `test_results`, `reviews`, `system_settings`, and `admin_audit_logs`.

Normalization and key rationale:
- Programs own sections; a section offering identifies a section in one academic term.
- Student academic records reference offerings and terms, preserving a student's term-by-term section history.
- Rooms reference a professor owner and one offering.
- Enrollments are unique per room/student and carry pending/active/rejected/removed status; `removed` is the stored state for disabled access or a student leaving, and the professor can re-enable a disabled enrollment without losing history.
- Submissions are unique per challenge/student, enforcing one attempt.
- Test results are constrained to test cases belonging to the submission's challenge.
- Role-specific ownership is guarded using role checks and composite references; roles remain a small fixed set.
- Automated, manual, and final score columns make the grading split explicit.

Historical protection includes closed-term record guards, classroom ownership/role guards, enrollment transition guards, one-attempt constraints, test-case/language/rubric locks after submissions, and deletion restrictions for records with dependent history.

## 5. Migration and installation

- Clean install: `scripts/install_schema.php`; refuses a non-empty database.
- Upgrade: `scripts/migrate_phase13_academic_model.php`, from v12 to v13.
- Apply requires `--backup-confirmed`; `--dry-run` performs preflight only.
- Phase 13 is irreversible: institution rows and legacy columns are removed. There is no automatic down migration. Recovery requires restoring a verified pre-migration backup.
- `./coderoom start` runs legacy phases 10–12 as v13 no-ops, performs the Phase 13 dry run, creates a database dump before applying, and stops if the backup is empty.
- Keep the backup file created before migration. Do not remove it until the upgraded database and application have been accepted.
- Tests used isolated databases: `coderoom_schema_test_*`, `coderoom_schema_upgrade_*`, `coderoom_schema_clean_*`, `coderoom_test`, and `coderoom_install_test`.
- Do not run migration/reset scripts against the real `coderoom` database as a test. Never run destructive schema setup against a user database.

## 6. Backend API contract and endpoints

Authoritative contract: `docs/api/openapi.yaml` (OpenAPI 3.1). Source of truth for exact request/response serialization remains `src/routes/*.php` and the integration tests.

| Method | Endpoint | Access / ownership | Contract and frontend consumer |
|---|---|---|---|
| POST | `/register` | Public; disabled (403) | Student accounts are created by professors through classroom CSV rosters; no public self-registration. |
| POST | `/resend-otp` | Public; deprecated compatibility response | Does not issue codes; returns a clear legacy response. `/verify-email` is removed. |
| POST | `/login`, `/logout`; GET `/me` | Session | Login accepts Student ID or school email; `must_change_password` gates every route except `/me`, `/change-password` and `/logout`. |
| POST | `/forgot-password`, `/reset-password`, `/change-password` | Email recovery disabled (503); authenticated password change | Administrator resets local passwords; student must change the temporary password before entering CodeRoom. |
| PUT | `/settings` | Authenticated user | Profile settings; App settings screen |
| GET | `/academic-structure` | Public read | Active programs, sections, current term; Auth and RoomForm |
| GET | `/terms` | Authenticated | Terms and current term; App and RoomForm |
| GET | `/dashboard` | Student/professor only | Role-specific dashboard; StudentHome/ProfHome |
| GET | `/admin/overview` | Admin only | Counts and audit log only; AdminOverview |
| GET/POST | `/admin/programs` | Admin only | List/create programs; AcademicStructure |
| PUT | `/admin/programs/{id}` | Admin only | Update program name/active state; AcademicStructure |
| GET/POST | `/admin/sections` | Admin only | List/create sections; AcademicStructure |
| DELETE | `/admin/sections/{id}` | Admin only | Delete only when no history references it; AcademicStructure |
| GET/POST | `/admin/terms` | Admin only | List/create terms; AcademicStructure |
| POST | `/admin/terms/{id}/current`, `/close` | Admin only | Change current term / close term; AcademicStructure |
| GET | `/admin/users` | Admin only | User list; ManageUsers |
| POST | `/admin/users`, `/admin/users/import` | Admin only | Create/import administrator and professor accounts only; ManageUsers |
| PUT/DELETE | `/admin/users/{id}` | Admin only | Update/delete administrator/professor accounts only; student profiles and classroom membership are professor-managed |
| GET | `/admin/users/{id}/records` | Admin only | Academic history; endpoint available |
| POST | `/admin/users/{id}/status`, `/reset-password` | Admin only | Account activation/deactivation and one-time local password reset; ManageUsers |
| GET/POST | `/rooms` | Professor-owned / student-visible | List/create; create requires name, subject_code, section_id and optional term_id; ProfHome/RoomForm |
| POST | `/rooms/join` | Student | Creates pending enrollment; StudentHome |
| GET/PUT/DELETE | `/rooms/{id}` | Owning professor or enrolled student | Detail/update/delete; student non-active status gets card only; room screens |
| PUT | `/rooms/{id}/archive` | Owning professor | Archive/restore; ProfHome/ProfRoomView |
| DELETE | `/rooms/{id}/leave` | Enrolled student | Cancel pending or leave active while preserving work; StudentHome |
| GET/POST | `/rooms/{id}/enrollments`, `/rooms/{id}/enrollments/{eid}` | Owning professor | List and approve/reject/disable/re-enable students; disabling preserves enrollment, submissions, grades, and feedback |
| POST/GET | `/rooms/{id}/roster/import`, `/roster/export` | Owning professor | Batch student import and roster export; ProfRoomView |
| POST/GET | `/rooms/{id}/challenges`, `/challenges`, `/challenges/{id}` | Owning professor / enrolled student read | Challenge CRUD/detail; CreateChallenge and student screens |
| POST | `/rooms/{id}/challenges/import`; GET `/rooms/{id}/challenges/export` | Owning professor | Challenge bulk import/export; ProfRoomView |
| POST/DELETE | `/rooms/{id}/posts`, `/rooms/{id}/posts/{postId}` | Owning professor | Classroom announcements; Posts |
| GET | `/rooms/{id}/live-monitor` | Owning professor | Live activity; ProfRoomView |
| POST | `/rooms/{id}/batch-approve` | Owning professor | Batch grade eligible all-pass submissions; ProfRoomView |
| POST | `/challenges/{id}/run`, `/code/run` | Enrolled student / owning professor reference run | Code/test execution; ChallengeEditor/CreateChallenge |
| POST | `/challenges/{id}/submit`, `/submissions/{id}/submit` | Owning student | Final one-attempt submission; ChallengeEditor |
| PUT/GET | `/submissions/{id}` | Owning student draft / authorized owner detail | Draft and result detail; ChallengeEditor/ResultView/ReviewScreen |
| GET | `/submissions` | Owning professor | Filtered submission list; SubmissionsList |
| POST | `/submissions/{id}/review`, `/grade` | Owning professor | Rubric review and separate auto/manual/final scores; ReviewScreen |
| POST | `/activity-log` | Submission owner or room-owning professor | Bounded activity counters; editor |
| POST/GET/DELETE | `/challenges/{id}/terminal`, `/terminal/{id}` | Authorized challenge session | Interactive terminal; ChallengeEditor |

Removed legacy routes: `GET/POST /academic-term`, `GET /institutions`, and `POST/PUT /admin/institutions*`. No institution_id filter is part of the v13 contract.

## 7. Frontend alignment

- `frontend/src/api.js`: removed legacy institution/academic-term calls; added academic structure, terms, admin program/section/term, enrollment and roster calls. Admin reset-password now sends no request body.
- `frontend/src/App.jsx`: role detection uses `user.role`; forced temporary-password screen is enforced from session state and the 403 `password_change_required` event.
- `screens/Auth.jsx`: sign-in accepts Student ID or school email; public student registration is removed and directs students to their professor.
- `screens/Admin.jsx`: manages administrator/professor accounts and academic structure. Student creation/profile editing/deletion is professor-managed; admin retains global status and password-reset controls.
- `RoomForm.jsx`: selects section and academic term and sends the v13 classroom payload.
- `CreateChallenge.jsx`: removed obsolete target_section control.
- `ProfRoomView.jsx`: pending enrollment approvals, CSV roster import/export requiring Student ID, remove-from-class, and one shared temporary password per import batch.
- `StudentHome.jsx` / `StudentRoomView.jsx`: pending enrollment messaging and class-content gating states.
- `ResultView.jsx`: shows automated, manual and final score breakdown.
- `components/Classes.jsx`, `ProfHome.jsx`, and room views handle the new nested section/term response shape.
- CSV is the deliberate, final roster import/export format. XLSX is out of scope; no XLSX dependency or parser remains.
- Production assets in `public/dist/` were rebuilt.

## 8. Security and authorization review

Findings verified by tests and code inspection:
- Admin access to classrooms, submissions, grade details, and professor dashboards is denied server-side.
- Professor classroom operations and review are ownership-scoped.
- Student classroom content is gated until enrollment is active; pending/rejected/disabled states receive no classroom posts/challenges. Professors can re-enable disabled enrollments without deleting history.
- Role/ownership, one-attempt, cross-challenge test-result, assessment-definition lock, score range, and destructive-delete protections are exercised in SQL/API tests.
- Temporary credentials are returned once and stored as hashes; all new students in one professor roster-import batch share one random temporary password, and backend auth requires a change before classroom access.
- Roster imports do not overwrite existing accounts and reject an email paired with a different Student ID.
- Admin cannot create, edit, or delete student accounts; professor-owned classroom roster operations manage student membership. Admin retains account-level reset/deactivation controls.
- No institutions or institution_id columns remain in the v13 schema.

Skill/reviewer usage:
- For this finalization pass, read the verification-loop, api-design, and database-migrations skills plus the code-reviewer, react-reviewer, and typescript-reviewer role instructions.
- No autonomous reviewer agent was executed; no agent sign-off is claimed. Findings were checked manually against the changed files and test evidence.
- OpenAPI YAML parses and documents 56 paths. Some legacy request/response bodies remain generic JSON schemas; exact field-level contract tightening is a documentation improvement, not a runtime test failure.

## 9. Verification results

| Check | Command | Result | Evidence / notes |
|---|---|---|---|
| Schema clean install + negative constraints | `php tests/schema_test.php` | PASS 80/80 | Real SQL operations on a throwaway schema database |
| v12 → v13 migration | `php tests/migration_test.php` | PASS 40/40 | Dry run, refusal without confirmation, apply, idempotency and post-upgrade protections |
| API integration | `TMPDIR=$HOME/Work/.cr_tmp/tmp php tests/api_test.php` | PASS 97/97 | Includes local-only account provisioning, Student ID login, shared batch password, mismatch protection, admin recovery and grader workflows; host-visible TMPDIR required |
| Fresh install/repeated startup | `TMPDIR=$HOME/Work/.cr_tmp/tmp php tests/install_test.php` | PASS 16/16 | Isolated install database |
| Legacy startup order | `php ~/Work/.cr_tmp/legacy_start.php` | PASS | Phases 10–12 followed by Phase 13 dry run on a v12 fixture |
| PHP syntax | `find src scripts tests public -type f -name '*.php' -print0 | xargs -0 -n1 php -l` | PASS | 42 PHP files; no syntax errors |
| OpenAPI YAML parse | Ruby YAML parser on `docs/api/openapi.yaml` | PASS | YAML parsed successfully; 56 paths |
| Frontend production build | `npm run build` in `frontend/` | PASS | Vite 5.4.21; large CodeMirror chunk warning remains |
| Playwright E2E | `TMPDIR=$HOME/Work/.cr_tmp/tmp npm run test:e2e --prefix frontend` | PASS 15, SKIP 24 (39 total) | One worker; account-policy tests and forced first-login modal verified on desktop; screen checks also run at tablet/mobile sizes. The expanded two-student shared-password scenario also passed a targeted rerun (1/1). |
| Lint/type checks | No configured lint/typecheck script | NOT RUN | Build and Playwright are the available frontend checks |
| Security review agent | Agency-agent lookup | NOT AVAILABLE | Manual code/test review only; no agent sign-off |
| Diff whitespace check | `git diff --check` | PASS | No whitespace errors |
| Target LAN acceptance | Not run | NOT RUN | Must be tested on the actual lab network/server |

The npm CLI emitted a warning that npm 12.2.3 does not officially support the installed Node.js 20.20.2 version. The build still completed successfully. Vite also warns that the CodeMirror vendor chunk exceeds 500 kB.

## 10. Exact changed paths

Tracked modified:
- `CONTEXT.md`, `DESIGN.md`, `PRODUCT.md`, `coderoom`, `db/schema.sql`
- `frontend/src/App.jsx`, `frontend/src/api.js`, `frontend/src/components/Classes.jsx`, `frontend/src/screens/Admin.jsx`, `frontend/src/screens/Auth.jsx`, `frontend/src/screens/Landing.jsx`
- `frontend/src/screens/professor/CreateChallenge.jsx`, `ProfHome.jsx`, `ProfRoomView.jsx`, `RoomForm.jsx`
- `frontend/src/screens/student/ResultView.jsx`, `StudentHome.jsx`, `StudentRoomView.jsx`
- `frontend/src/styles/app.css`, `frontend/src/utils/exportImport.js`
- `frontend/playwright.config.js`, `frontend/tests/e2e/helpers.js`, `screens.spec.js`, `workflow.spec.js`
- `public/dist/index.html` and generated hashed assets (old hashed bundles removed and current build outputs added)
- `scripts/migrate_phase10_institutions_posts.php`, `scripts/seed_admin.php`, `seed_default_admin.php`, `seed_demo_accounts.php`, `seed_sample_data.php`, `setup_test_db.php`
- `src/auth.php`, `src/challenge_access.php`, `src/routes/admin_routes.php`, `auth_routes.php`, `challenge_routes.php`, `dashboard_routes.php`, `room_routes.php`, `submission_routes.php`, `src/rubrics.php`
- `tests/api_test.php`, `tests/db_review.php`, `tests/install_test.php`

Tracked deletions:
- `src/institutions.php`, `src/term.php`
- Replaced generated assets: `public/dist/assets/Admin-CCaz6NsG.js`, `Cases-CWSlfa0f.js`, `Professor-B3l5GBm5.js`, `Student-CAJW8SQG.js`, `exportImport-N-uf5ccD.js`, `index-CCAcrBO0.js`, and `index-DPuEETl_.css`.

New/untracked task files:
- `docs/api/openapi.yaml`
- `docs/claude-handoff/CLAUDE_CODE_PROMPT.md`, `README.md`, `CLAUDE_AUDIT_TRANSCRIPT.txt`, `SCHEMA_API_HANDOFF.md`
- `docs/reports/SCHEMA_API_FINALIZATION_REPORT.md`
- `frontend/tests/e2e/admin-roster.spec.js`
- `scripts/install_schema.php`, `scripts/migrate_phase11_account_status_and_integrity.php`, `scripts/migrate_phase12_remove_subscriptions.php`, `scripts/migrate_phase13_academic_model.php`
- `src/academic.php`, `src/roster.php`
- `tests/fixtures/schema_v12_legacy.sql`, `tests/migration_test.php`, `tests/schema_test.php`
- Current Vite build assets: `Admin-DgPiaEw1.js`, `Cases-115oUjbH.js`, `Professor-cvpxCWDF.js`, `Student-i-8td7tU.js`, `exportImport-DH3d9ONb.js`, `index-C-2u4fua.css`, `index-C4jyTqNu.js`, and the current `vendor-*` bundles and font assets.

Preserved pre-existing untracked file:
- `scripts/.tmp_demo_login_smoke.php` (not modified or deleted).

## 11. Remaining risks and next steps

1. Perform supervised LAN acceptance: install on the intended lab host, connect student clients through the switch, verify normal workflows without internet access, and confirm Docker grader availability on that host.
2. Rehearse the academic-defense demonstration using the tested Admin → Professor → Student → coding challenge → automated grading → manual review flow.
3. Tighten generic OpenAPI request/response schemas to exact field-level contracts when documentation time is available; the current YAML parses and covers 58 paths.
4. Before any real v12 upgrade, create and verify a backup, retain it, and schedule a maintenance window. Phase 13 has no automatic rollback.

No additional product features are recommended for this defense scope.

## 12. Acceptance

- Local verification: **VERIFIED** for the tests and build listed above.
- Roster import/export: **CSV supported by design; XLSX intentionally excluded**.
- Target LAN/lab acceptance: **NOT PERFORMED**; deployment readiness is therefore not yet verified.
- Academic-defense status: **READY FOR REHEARSAL**, subject to the target-environment demonstration.
