# CodeRoom schema and API finalization handoff

This folder contains the handoff package for Claude Code / Claude Pro.

## Start here

1. Open `CLAUDE_CODE_PROMPT.md` and follow it as the task brief.
2. Read `CLAUDE_AUDIT_TRANSCRIPT.txt` as historical audit evidence only.
3. Work from the actual repository files, especially:
   - `CONTEXT.md`
   - `PRODUCT.md`
   - `CLAUDE.md`
   - `db/schema.sql`
   - `src/`
   - `frontend/`
   - `tests/`
   - `scripts/`

## Important source distinction

The transcript is not the final SQL schema. It reports an earlier 18-table/15-trigger proposal and a later generated script whose reported count was 19 tables/18 triggers, despite its header saying 18 tables. The full final SQL and its grants file are not included in the transcript. Do not reconstruct or assume that SQL from fragments.

The repository's current `db/schema.sql` is a separate, older 13-table schema and currently includes an `institutions` table. The user's confirmed decision is to remove the institutions/multi-tenant model and keep CodeRoom as a WMSU-local deployment. Claude must audit the current repository and produce the actual final schema, not simply copy either historical count.

## Required report

Write the final report to:

`docs/reports/SCHEMA_API_FINALIZATION_REPORT.md`

The report must list exact changed paths, schema table/view/trigger counts, migration approach, endpoint changes, frontend contract changes, tests and their actual outcomes, and all remaining blockers.

## Safety

The working tree was already dirty when this handoff was created. Preserve all existing modifications and untracked files. Do not reset, clean, checkout, revert, commit, push, deploy, or run migrations against a real database without explicit approval.
