# Handoff

Read `CONTEXT.md` section 22 first, then `docs/REVAMP_REPORT.md`.

## Try it

```bash
git switch staging
./coderoom start        # http://localhost:8080
```

## Next steps

1. Look through `staging`. If it is good, merge it into `main`.
2. Try `offline-switch-fixes` with a real switch: `sudo -v && ./coderoom start --switch <network card>`. Then merge it into `staging`.
3. Decide on the items under "Still open" in the report.

## Tests

Both suites rebuild `coderoom_test` and leave `coderoom` alone. Run them one at a time, because they share that database.

```bash
php tests/api_test.php
cd frontend && npm run test:e2e
```

## Undo

Database backups from before and after the change are in `storage/backups/` (not in git). `coderoom_20261213_025751.sql` is from before the accounts were moved.

## Good to know

- `public/dist/` is committed, so run `npm run build` in `frontend/` after changing the interface.
- Terminal runs use a background PHP process each (`src/terminal_worker.php`); their files are in a private folder under the system temp directory.
- `scripts/.tmp_demo_login_smoke.php` was already there, untracked, and was left alone.
