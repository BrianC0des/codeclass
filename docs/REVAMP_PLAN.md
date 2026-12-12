# CodeRoom revamp plan (December 2026)

Branch: `staging`. Each phase ends at a checkpoint that must pass before the next starts.

| Phase | Scope | Checkpoint |
| --- | --- | --- |
| 1. Schools and joining | One institution resolver for every account path, repair migration, time zone | Same-domain student joins; other school refused |
| 2. Grading core | Grader failures never cost an attempt, criterion ids, server-side totals, sealed challenges, saved announcements | `php tests/api_test.php` passes |
| 3. Code workspace | Full-screen editor, interactive terminal, sample and custom cases, submit flow | Playwright: write, run, type input, submit |
| 4. Professor flow | Challenge builder with reference-solution check, rubric builder, side-by-side review | Playwright: create, review, return grade |
| 5. Visual system | New tokens, type, shell, lists; remove decoration that carries no meaning; real URLs | Screenshots at desktop and mobile widths |
| 6. Release | Build, all suites, report, handoff, push `staging` | Clean tree, pushed branch |

Offline switch problems are fixed on `offline-switch-fixes`, not here.

## What we took from other products

- **HackerRank**: statement beside the editor, results below it, custom input that never affects the score.
- **CodeGrade**: automatic criteria are filled from test results; people only score what tests cannot see.
- **Gradescope**: the rubric sits beside the code while grading, and the total updates as you click.
