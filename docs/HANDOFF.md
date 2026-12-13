# Handoff

Read `docs/FINAL_VERIFICATION.md` first, then `CONTEXT.md` sections 22 and 23.

## Try it

```bash
git switch staging
./coderoom start        # http://localhost:8080
```

## Next steps

1. Decide on merging `offline-switch-fixes` into `staging`. **`staging` alone does not protect your internet connection in `--switch` mode.** After merging, run all the tests again.
2. Try switch mode with a real switch and PCs: `sudo -v && ./coderoom start --switch <network card>`.
3. Change or delete users 8 and 9, which use a common password.
4. Look through `staging`; merge into `main` when satisfied.

## Tests

The first two rebuild `coderoom_test`, so run them one at a time. None of them changes `coderoom`.

```bash
php tests/api_test.php
cd frontend && npm run test:e2e && cd ..
php tests/install_test.php     # uses coderoom_install_test
php tests/sandbox_test.php     # Docker only
php tests/db_review.php        # read-only look at the real database
```

## Undo

Database backups are in `storage/backups/` (not in git). `coderoom_20261213_111901.sql` is from before the follow-up audit; `coderoom_20261213_025751.sql` is from before accounts were moved to their correct schools.

## Good to know

- `public/dist/` is committed, so run `npm run build` in `frontend/` after changing the interface.
- Terminal runs use a background PHP process each (`src/terminal_worker.php`); their files are in a private folder under the system temp directory.
- `scripts/.tmp_demo_login_smoke.php` is untracked and was left alone.
