# Phase 1 Review & Constitutional Validation (`phase-1-auth`)

## 1. Standards & Security Review
- **Strict `@wmsu.edu.ph` & Unique Student ID**:
  - `uq_users_student_number` unique index added to `users` in MySQL and [`db/schema.sql`](file:///home/devchan/Work/CodeRoom/db/schema.sql#L28).
  - Backend [`src/routes/auth_routes.php`](file:///home/devchan/Work/CodeRoom/src/routes/auth_routes.php#L67-L74) enforces `@wmsu.edu.ph` suffix, Student ID format (`/^[A-Z0-9-]{5,20}$/`), and blocks duplicate Student ID claims.
- **6-Digit OTP Verification & Password Recovery**:
  - OTPs are generated via CSPRNG `random_int(100000, 999999)` and stored hashed via `password_hash()` with a strict 10-minute `otp_expires_at` window.
  - Password recovery (`POST /api/forgot-password`) requires matching `student_number` for students before issuing a reset OTP.
- **Session & Brute-Force Hardening**:
  - `session_regenerate_id(true)` called in [`src/auth.php`](file:///home/devchan/Work/CodeRoom/src/auth.php#L16-L21) on login and OTP verification.
  - 5 failed login attempts trigger a 5-minute `locked_until` lockout (`HTTP 429`).
- **Offline LAN Lab Readiness**:
  - External Google Fonts CDN requests removed from [`frontend/index.html`](file:///home/devchan/Work/CodeRoom/frontend/index.html) and [`frontend/src/styles.css`](file:///home/devchan/Work/CodeRoom/frontend/src/styles.css).
  - Admin 1-click verification override (`POST /api/admin/users/:id/verify`) added to [`src/routes/admin_routes.php`](file:///home/devchan/Work/CodeRoom/src/routes/admin_routes.php#L130-L141) and [`Admin.jsx`](file:///home/devchan/Work/CodeRoom/frontend/src/screens/Admin.jsx#L199-L207).

## 2. Verification Results
- `php -l` passed on all modified/created PHP files (`0 errors`).
- `php scripts/migrate_phase1_auth.php` applied cleanly to `coderoom-mysql`.
- `npm run build` bundled cleanly (`✓ OK (exit 0)`).
