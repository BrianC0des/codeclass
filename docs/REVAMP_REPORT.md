# Revamp report, 13 December 2026

Branches: `staging` (the revamp) and `offline-switch-fixes` (staging plus the `--switch` fixes). `main` was not changed.

## The bug you reported

A student could not join a professor's class even with the same email domain. Some screens and scripts put people in school 1 whatever their email said, and `./coderoom start` did it again on every launch. People now belong to the school that owns their email domain. Your database had 9 accounts and 1 class in the wrong school; they were moved.

## Other bugs found and fixed

- Deadlines were compared in UTC, so they were 8 hours off. The server now uses `Asia/Manila` (`APP_TIMEZONE` changes it).
- A professor's score and rubric could disagree. The total is now always the sum of the criteria.
- If the code runner was down, a student could lose their only attempt. Submitting now fails safely.
- Student averages counted work that had not been reviewed.
- Importing a CSV gave every account the password `password123`, and reset existing ones. New accounts now get a random password, downloaded once.
- CSV exports could carry spreadsheet formulas typed by students.
- The live monitor ignored paste and cut attempts.
- `seed_default_admin.php` created an admin with the password `admin123`. It is now random.

## What is new

- **Coding screen:** fills the window. Students start from an empty file and write a whole program. *Run* opens a real terminal where they type input while it runs; *Run tests* checks the samples and any cases they add.
- **Challenges:** three tabs (Problem, Test cases, Grading). Professors can paste their own solution to fill in or check expected outputs.
- **Rubrics:** criteria with points and levels that must total 100. Students see them before starting, professors score beside the code, and the result shows the same rubric.
- **Interface:** new design throughout (see `DESIGN.md`), a URL for every screen, working back button, phone and tablet layouts.

## Removed

- Made-up content: sample admin logs, uptime, sample schools.
- The licence activation wizard and pricing page. Schools now have a plain edit form.
- Notification switches that did nothing, and the floating help button.
- Old browser tests and QA scripts (`frontend/tests/e2e/prepare-qa.php`, `scripts/start_qa_api.sh`), replaced by the new suites.

## How it was checked

| Check | Result |
| --- | --- |
| `php tests/api_test.php` | 37 passed |
| `npm run test:e2e` | 5 passed; 4 skipped on purpose (the full workflow runs on desktop only) |
| `bash tests/switch_test.sh` (on `offline-switch-fixes`) | 10 passed |
| `./coderoom start` with the real database | Started, healthy, no data changed |

## Not checked

- `--switch` with a real switch and real PCs. It was tested in a simulated network, without the firewall steps.
- A full lab at once. The default went from 8 to 24 PHP workers, but no load test was run.
- `./coderoom setup` on a computer that has never run CodeRoom.
- Sending real email.

## Still open

- **Two accounts in your database use an easy default password** (user 8, a professor, and user 9, a student). They look like sample accounts. Change the passwords or delete them before class.
- The school year and semester are shared by all schools.
- `scripts/seed_sample_data.php` still uses `password123`. Do not run it on a real server.
- `/api/subscriptions/checkout` still exists on the server but nothing uses it.

## Follow-up audit, same day

A later pass found and fixed more: a fresh-install crash, demo passwords resetting on every start, unlimited guessing of reset codes, and administrator access across schools. The `/api/subscriptions` endpoints listed above under "Still open" are now removed, and the school term is now per school. Details and current test counts: `docs/FINAL_VERIFICATION.md`.
