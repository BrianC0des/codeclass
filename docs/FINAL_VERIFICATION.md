# Final verification, 13 December 2026

## Read this first

**`staging` does not stop `--switch` from configuring your internet connection.** That safety check exists only on `offline-switch-fixes`. Until the two are merged, run switch mode from `offline-switch-fixes`, which does not have today's repairs. A trial merge showed no conflicts. Merging needs your approval.

## Verdict against the acceptance criteria

| Criterion | Result |
| --- | --- |
| Fresh install | Passes in a throwaway database. Not tried on a clean computer. |
| Repeated startup | Passes (throwaway database, and two real start/stop cycles with identical table checksums) |
| Institutions kept and resolved | Passes |
| Cross-school access blocked | Passes for teaching and dashboard routes. The admin pages are platform-wide by design. |
| Students join their professor's room | Passes |
| Code editor and runner | Passes (API, browser and sandbox tests) |
| Rubric grading | Passes |
| Authentication | Passes, with the limits below. Real email sending not tested. |
| Offline switch mode | Automated test passes on `offline-switch-fixes` only. No hardware test. |
| Frontend build, API and browser suites | Pass |
| Critical vulnerabilities | The ones found are fixed. This was a code review and tests, not a penetration test. |

## Issues found, causes and changes

| Issue | Cause | Change |
| --- | --- | --- |
| Fresh install could not create the default admin | `institution_id` has no default and two seed scripts omitted it | Both resolve the school from the email, and stop safely if it is unknown |
| Every start reset the five demo accounts' passwords, names and roles | Upsert on each launch | Only missing accounts are created; `--reset` is explicit |
| Reset codes could be guessed without limit | No attempt limit | Code destroyed after 5 wrong guesses; 5 codes per account per 10 minutes |
| "Resend code" issued reset codes without the Student ID | Purpose taken from the request | Resend is for sign-up verification only |
| One-time codes were written to `storage/logs/otp.log` | Offline fallback | No longer logged |
| Password change or reset left other sessions signed in | Session not tied to the password | It now is |
| Other machines on the LAN were allowed cross-origin | CORS accepted any private address | Same origin and the local dev server only |
| Server errors showed internal details | Exception text returned in offline mode | Generic messages; details go to the server log |
| Administrators saw and changed other schools' classes, grades and dashboard figures | `is_admin` skipped the school check | Admin teaching access is limited to their own school |
| Any professor changed every school's academic term | One global setting | Stored per school |
| Editing rubric points after submission left scores that did not match | No guard | Points and criteria lock after the first submission; wording stays editable |
| A runner that could not see the code scored 0 and used the only attempt | Reported as a compile error | Treated as an outage (503), attempt kept |
| Deleting a user with work, or bad school edits, gave a server error | Unhandled constraints | Clear messages |
| Unused mock payment endpoints could rename schools | Left over | Removed |
| A database with tables but no `users` table would be dropped by startup | `schema.sql` begins with `DROP DATABASE` | Startup refuses |

Files: `coderoom`, `public/index.php`, `public/dist/`, `frontend/src/api.js`, `scripts/seed_admin.php`, `scripts/seed_default_admin.php`, `scripts/seed_demo_accounts.php`, `scripts/setup_test_db.php`, `src/{auth,challenge_access,grader,mailer,term,throttle}.php`, `src/routes/*.php`, `tests/{api,install,sandbox}_test.php`, `tests/db_review.php`, and the documents.

## Tests run

| Command | Passed | Failed | Skipped |
| --- | --- | --- | --- |
| `php tests/api_test.php` | 55 | 0 | 0 |
| `php tests/install_test.php` | 14 | 0 | 0 |
| `php tests/sandbox_test.php` | 19 | 0 | 0 |
| `npx playwright test` (after `npm run build`) | 5 | 0 | 4 (full workflow is desktop only) |
| `bash tests/switch_test.sh` (on `offline-switch-fixes`) | 10 | 0 | 0 |
| `php -l` on 37 PHP files | 37 | 0 | 0 |
| `npm run build` | succeeded (warns that the editor bundle exceeds 500 kB) | | |
| `npm audit --omit=dev` | 0 vulnerabilities | | |
| `npm audit` (with dev tools) | 2 (1 high, 1 moderate) in the build tooling | | |
| `shellcheck` on `staging` scripts | 1 warning in the switch code, already fixed on `offline-switch-fixes` | | |

There are no JavaScript unit tests and no configured PHP or JavaScript linter.

When the tests are run through the Antigravity bridge, set `TMPDIR` to a folder Docker can see, for example `TMPDIR=$HOME/.cache/coderoom-tmp`. The bridge's own `/tmp` is not visible to Docker; the first API run failed 5 checks for this reason.

## Real database (read-only review)

4 schools, 14 users, 5 rooms, 8 enrolments, 2 challenges, 3 submissions, 1 review.

- No account, room or enrolment is in the wrong school. No room is owned by a non-professor.
- User 8 (professor) and user 9 (student) still use a common password. Neither owns a room, is enrolled or has submissions. **Not changed.**
- One pair of accounts shares a name. Not examined further.
- One administrator.

**Backup:** `storage/backups/coderoom_20261213_111901.sql`, taken before any work today. No accounts were edited.

## Remaining limitations

- Traffic is plain HTTP on the LAN, so it is not encrypted.
- In offline mode the sign-up code appears on screen, so owning the email address is not proven.
- Password reset by email is unavailable offline; an administrator sets a new password in Users.
- No per-address rate limit on sign-up or sign-in. Sign-in and reset messages reveal whether an account exists, and 5 bad passwords lock an account for 5 minutes, which someone could do on purpose.
- Administrators manage users and schools across the whole platform.
- `CONTEXT.md` says only a room's creator reviews its work; same-school administrators can too.
- Not tested: a real switch or firewall, Windows and Mac clients, a full lab under load, `./coderoom setup` on a new computer, real email.
- Screens were checked automatically for script errors and sideways scrolling at three sizes. Nobody reviewed the visual design today.
- `scripts/seed_sample_data.php` still uses a shared weak password. Do not run it on a real server.
- `storage/logs/otp.log` still holds old, expired codes; delete it when convenient.

## Git

`main` untouched. Repairs are committed to `staging`; nothing merged or pushed. `offline-switch-fixes` unchanged. The untracked `scripts/.tmp_demo_login_smoke.php` (a demo sign-in check) was inspected and left uncommitted.

## Starting CodeRoom

```bash
git switch staging
./coderoom start          # http://localhost:8080
./coderoom stop
```

Demo sign-ins are in `DEMO-ACCOUNTS.md` (private, not in git). Everyone signed in before this change has to sign in once more.
