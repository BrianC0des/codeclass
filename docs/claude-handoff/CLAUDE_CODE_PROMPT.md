# Claude Code / Claude Pro task: finalize CodeRoom schema, backend API, and frontend

You are continuing the CodeRoom project in a repository that may differ from the repository used in an earlier session. Your job is to inspect the actual current repository, finalize the database schema, then bring backend endpoints and frontend consumers into agreement with that schema and the confirmed product requirements.

Do not assume this is a greenfield project. Do not assume the previous proposed SQL is final.

## 0. Required first steps

1. Confirm the repository root. The last known local path is `/home/devchan/Work/CodeRoom`, but verify the current working directory and repository identity before editing.
2. Read these files first:
   - `CLAUDE.md`
   - `CONTEXT.md`
   - `PRODUCT.md`
   - `docs/HANDOFF.md`
   - `db/schema.sql`
   - `docs/claude-handoff/README.md`
   - `docs/claude-handoff/CLAUDE_AUDIT_TRANSCRIPT.txt`
3. Inspect `git status --short`, current branch, and recent history. The working tree was already dirty when this handoff was prepared. Preserve every pre-existing tracked modification and untracked file. Do not overwrite or “clean up” unrelated work.
4. Map the actual backend routes, SQL queries, frontend API calls/types, forms, auth state, and tests before making changes.
5. If this prompt is being run in a different repository, identify its real paths and adapt the report to those paths. Do not blindly copy paths from this prompt.

## 1. Use the repository's skills and review agents

Read `/home/devchan/Work/ecc-adapter/dist/SKILLS_INDEX.md` first. Load the complete relevant skills from that index before implementation. At minimum, use the skills matching these tasks:

- `database-migrations` — schema and migration safety.
- `contract-first` — one authoritative backend/frontend API contract.
- `api-design` — resource naming, status codes, validation, and response shapes.
- `backend-patterns` — PHP backend architecture only where the skill guidance applies; do not blindly apply Node/Express examples to PHP.
- `frontend-patterns` and `react-patterns` — React frontend integration.
- `security-review` — auth, authorization, validation, and data access.
- `verification-loop` — final build/test/security/diff verification.
- Use `agent-harness-construction` to keep work phases, tool outputs, recovery steps, and completion checks explicit.

Use the relevant review roles from the same index after changes:
- database reviewer for schema/migrations;
- security reviewer for auth and API authorization;
- React reviewer for React/JSX changes;
- TypeScript reviewer for JS/TS changes where applicable;
- general code reviewer after implementation.

If a named skill or agent is not available, say so in the report and perform an equivalent manual review. Do not claim a review agent ran if it did not.

## 2. Product decisions — treat these as confirmed constraints

Keep the product simple. Do not reintroduce multi-tenancy, institutions, subscription plans, cloud sync, microservices, or unnecessary architecture.

### Deployment and purpose
- CodeRoom is a local/LAN programming classroom and assessment platform.
- A professor/lab computer hosts the app; students use browsers over the local network.
- Normal classroom operation must not require internet access.
- Google Classroom remains the place for ordinary assignments, announcements, and learning materials. CodeRoom focuses on programming practicals, coding challenges, code execution, automated test-case grading, manual rubric grading, submissions, and feedback.
- Do not claim a network switch fully prevents cheating; students may have cellular data or other network access.

### Accounts and access
- Roles are `admin`, `professor`, and `student`.
- Admin creates/manages administrator and professor accounts, manages programs/terms/sections, and retains global account status/password-reset controls. Admin cannot create, edit, or delete student accounts.
- Admin must not access classroom content, submissions, or grades.
- A professor owns and manages only their own classrooms. One professor per classroom; no co-teachers.
- Public student self-registration is disabled. Professors provision students through their own classroom CSV roster imports.
- Students join a classroom with a join code; enrollment can be pending until the professor approves or rejects it.
- Account status and enrollment status are separate concepts.
- Account status: active/inactive.
- Enrollment status: pending/active/rejected/removed.
- Professor roster CSV requires first_name, last_name, email, and student_number. All newly created students in one import batch share one random temporary password; only hashes are stored. Students must change it in a blocking first-login modal before accessing classrooms or assessments.
- Students sign in locally using Student ID or school email. No email OTP or online account synchronization is used. Local password recovery is administrator-managed.
- Professors can export their own classroom roster/student data.
- Students can belong to multiple classrooms.

### Academic structure
- Programs are created/managed by admin.
- Academic terms contain school year and semester.
- Sections belong to programs.
- Section offerings represent a section in a particular academic term.
- Student academic records preserve history.
- A classroom targets one section offering.
- Preserve academic history; do not silently rewrite closed historical records.

### Assessments
- One attempt/submission per student per challenge. Draft autosave is allowed only if it remains consistent with the one-attempt rule.
- One programming language per challenge.
- Automated test results and manual rubric scores/reviews may both contribute to grading.
- Preserve historical assessment integrity. Changes to test cases, expected outputs, language, rubric criteria, or maximum scores must not silently alter already-submitted/graded work.
- Enforce ownership, enrollment, roles, submission lifecycle, and grading permissions in the backend, not only in the frontend.
- Classroom deletion must not silently destroy submissions, grades, or academic history.

If the actual code contains a behavior that conflicts with one of these requirements, document it and resolve it deliberately. Do not preserve a conflicting legacy behavior merely because it already exists.

## 3. Resolve the schema first

The current repository's `db/schema.sql` was observed to be a 13-table schema and includes an `institutions` table plus institution-specific seed rows. That is not the intended final product model.

The historical transcript in `CLAUDE_AUDIT_TRANSCRIPT.txt` is useful evidence, but it is not a source of truth:
- It records an earlier candidate with 18 tables and 15 triggers.
- It then records a revised script with reported counts of 19 tables and 18 triggers, even though its header says 18 tables.
- It references a separate `coderoom_grants.sql` file that is not included here.
- The transcript includes test outcomes but not the complete final SQL, full test harness, or grants file.
- Do not reconstruct missing SQL from snippets or represent those historical tests as independently verified by you.

Audit the actual current schema and application queries. Establish:
- the real current table, view, index, FK, CHECK, generated-column, and trigger inventory;
- primary/unique keys and functional dependencies;
- role and ownership integrity;
- cascade/restrict behavior and historical data retention;
- submission lifecycle and one-attempt semantics;
- test-case/rubric immutability once submissions exist;
- score calculation and whether automated and manual grading are both represented correctly;
- MySQL version compatibility, PDO execution/import behavior, and transaction/locking assumptions;
- how the schema is installed and how existing installations are upgraded.

Produce the simplest robust normalized schema that implements the confirmed rules. Do not optimize for a target table count. Do not add tables merely to make the count match a previous proposal.

### Schema deliverables
- Update `db/schema.sql` to represent the final clean-install schema.
- Remove the institutions/multi-tenant model from the final design and update all dependent columns, FKs, seed data, queries, and permission checks.
- Never leave a destructive `DROP DATABASE IF EXISTS coderoom` in a script that could be mistaken for a normal upgrade. If a destructive reset is useful for local development, isolate it in a clearly named dev-only reset script and document the risk.
- Create an explicit migration path from the existing schema to the new schema using the project's existing migration conventions where possible. Inspect existing migration scripts before adding new ones.
- Do not run migrations against a real or user database. Use an isolated temporary MySQL database/container for tests.
- Keep clean-install and upgrade paths separate.
- Document backup requirements, migration order, irreversible steps, and recovery/rollback limitations.
- Test the schema from a clean database and test the upgrade from a fixture representing the current schema.
- Include negative tests for invalid role ownership, professor classroom isolation, enrollment gating, unauthorized grading/review, invalid submission transitions, cross-challenge test/rubric references, edits to assessment definitions after submission, and destructive deletion.
- Verify all intended FK and trigger protections with actual SQL operations, not just inspection.

## 4. Backend API and endpoint alignment

After the final schema is established, inspect every backend route and SQL statement. Update all endpoints, joins, inserts, updates, deletes, validation, authorization, response serialization, and tests to match the final schema.

Create or update one authoritative API contract (OpenAPI or an appropriately scoped machine-readable contract) before changing both sides independently. Keep it proportional to this PHP + React/Vite application; do not introduce a large contract-generation stack without need.

At minimum, audit:
- disabled public registration, Student ID/email login, logout, session/auth refresh, administrator-managed local password reset, and forced temporary-password change;
- admin user and program management;
- professor classroom creation/list/detail/update/archive;
- join-code enrollment requests and professor approval/rejection/removal;
- student roster import/export and temporary credentials;
- academic terms, programs, sections, offerings, and academic history;
- classroom posts if present in the actual requirements and current implementation;
- challenge CRUD and challenge targeting;
- submission draft autosave, final submit, automated grading, results, manual rubric scoring, review, and feedback;
- dashboard/monitoring endpoints;
- account activation/deactivation.

For each endpoint, verify:
- correct HTTP method and resource path;
- authenticated role and ownership checks;
- request validation and bounded input;
- stable success/error response shape and correct HTTP status;
- SQL uses only columns/tables that exist in the final schema;
- no institution_id or multi-tenant filtering remains unless a documented requirement is discovered and approved;
- no admin access to classroom/submission/grade content;
- professor access is limited to their own classrooms;
- students access only their own records and authorized classroom/challenge data;
- no insecure direct object reference or mass-assignment vulnerability;
- transactions are used where multiple related writes must succeed together.

## 5. Frontend alignment

Update React/Vite frontend API services, types/interfaces, forms, screens, route guards, auth context, and error handling to consume the finalized backend contract.

Audit every call site. Do not only update the shared API helper and assume screens are correct.

Ensure:
- role-aware navigation matches backend permissions;
- admin UI does not expose classroom content or grade access;
- professor views are scoped to owned classrooms;
- student enrollment states match pending/active/rejected/removed;
- account inactive state is handled clearly;
- temporary-password first-login flow is enforced;
- CSV import and export match backend formats and validation;
- challenge language, test cases, submission lifecycle, and grading payloads match the contract;
- loading, empty, validation, permission, and server-error states are handled;
- no UI-only security checks are relied upon.

Do not redesign unrelated UI or discard existing user work.

## 6. Tests and verification

Use isolated test data only. First inspect the existing test harness and database configuration. Never point destructive tests at the developer's normal `coderoom` database.

Add or update:
- schema install tests;
- migration/upgrade tests from the current schema fixture;
- DB integrity and negative authorization tests;
- API integration tests for all changed endpoints;
- frontend tests for affected workflows where the existing harness supports them.

Run the relevant checks and report exact commands and results:
- PHP syntax checks;
- backend/API tests;
- MySQL schema and migration tests;
- frontend tests;
- frontend production build;
- lint/type checks if configured;
- security review/grep;
- diff review.

A command that was not run must be marked NOT RUN. A test that failed must be reported as FAILED; do not hide it or label the project ready. Distinguish code inspection, tests executed, and target-environment acceptance.

## 7. Required report location and format

Create this exact report:

`docs/reports/SCHEMA_API_FINALIZATION_REPORT.md`

Include:
1. Executive result: READY / NOT READY.
2. Repository path, branch, and initial working-tree state.
3. Confirmed requirements implemented and any unresolved assumptions.
4. Final schema inventory: tables, views, indexes, FKs, checks, triggers, and stored routines (with counts).
5. Normalization rationale and important keys/functional dependencies.
6. Exact changed file paths.
7. Migration files, clean-install steps, upgrade steps, backup/recovery notes, and commands not to run on real data.
8. Endpoint matrix: method, path, role/ownership, request/response changes, frontend consumers.
9. Security and authorization findings.
10. Test commands and actual PASS/FAIL/NOT RUN results.
11. Review-agent/skill usage (name what actually ran).
12. Remaining risks, blockers, and next steps.

Also update `CONTEXT.md` with the final schema/API decisions and current status after implementation, without deleting unrelated project context.

## 8. Guardrails

- Preserve the pre-existing dirty working tree and untracked files.
- Do not delete `scripts/.tmp_demo_login_smoke.php`.
- Do not reset, clean, checkout, revert, or overwrite unrelated changes.
- Do not commit, push, deploy, or alter a live database.
- Do not run a destructive schema reset on the user's database.
- Do not fabricate test results, schema counts, file paths, endpoint behavior, or review-agent sign-off.
- Keep the architecture simple and local-first.
- If a requirement is ambiguous or conflicts with actual data integrity, stop and document the exact decision needed rather than silently inventing a rule.

## Definition of done

The task is complete only when:
- the final schema is coherent and its integrity rules are exercised by tests;
- an explicit safe migration path exists from the current schema;
- backend endpoints and permissions match that schema and the confirmed product rules;
- frontend API calls/forms/screens match the backend contract;
- relevant tests and build checks have actual recorded outcomes;
- database/security/code reviews have been performed or explicitly marked unavailable;
- `docs/reports/SCHEMA_API_FINALIZATION_REPORT.md` is complete;
- `CONTEXT.md` reflects the real final state.

Begin with inspection and an implementation plan. Then proceed in small verified phases. Do not stop after merely proposing a schema; complete the backend/frontend alignment and report.
