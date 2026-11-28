# Phase 1 Research: Authentication Hardening & Forgot Password (`phase-1-auth`)

## 1. Source Requirements
From `~/Notes/InkdropLocal/CODEROOM/phase-1-UyocAGYY.md`:
- **1.1 Improve the authentication**:
  - Prevent student impersonation (random Gmail + someone else's `student_number`).
  - Support **Online Registration (Email OTP verification)** → **Offline LAN Lab Login** (local password check without internet) + **Professor/Admin Offline Approval Fallback**.
  - Harden PHP sessions (`session_regenerate_id`, brute-force lockout, live DB status check).
- **1.2 Add proper Forgot Password feature**:
  - **Online Mode**: Student requests password reset via email → receives 6-digit OTP code → verifies OTP & sets new password.
  - **Offline LAN Lab Fallback**: When in an offline lab with no internet, student requests reset (or asks instructor) → Professor/Admin can view/generate a 6-digit reset code or reset the password from the dashboard.

---

## 2. Current Codebase Audit (Verified Locations)

| File | Current Implementation | Identified Gaps |
| :--- | :--- | :--- |
| [`db/schema.sql`](file:///home/devchan/Work/CodeRoom/db/schema.sql#L8-L24) | `users` table has `email UNIQUE`, `student_number VARCHAR(30) NULL` | • `student_number` is NOT `UNIQUE` (allows duplicate ID claims).<br>• Missing `is_verified`, `otp_code`, `otp_expires_at`, `otp_purpose`, and `failed_attempts` / `locked_until` columns. |
| [`src/auth.php`](file:///home/devchan/Work/CodeRoom/src/auth.php#L4-L46) | `start_session()`, `current_user()` reads `$_SESSION['user']` | • No `session_regenerate_id(true)` on login.<br>• `current_user()` never re-queries DB (deleted/unverified users stay logged in). |
| [`src/routes/auth_routes.php`](file:///home/devchan/Work/CodeRoom/src/routes/auth_routes.php#L10-L135) | `POST /api/register`, `POST /api/login`, `POST /api/logout`, `GET /api/me` | • `/api/register` immediately logs user in without email/OTP verification.<br>• No `/api/verify-otp`, `/api/resend-otp`, `/api/forgot-password`, or `/api/reset-password` routes.<br>• No brute-force lockout on `/api/login`. |
| [`src/routes/admin_routes.php`](file:///home/devchan/Work/CodeRoom/src/routes/admin_routes.php#L59-L147) | `GET /api/admin/users`, `POST /api/admin/users/:id/reset-password` | • Admin can reset passwords, but cannot toggle `is_verified` or view/issue offline OTP codes for students in an offline lab. |
| [`frontend/src/screens/Auth.jsx`](file:///home/devchan/Work/CodeRoom/frontend/src/screens/Auth.jsx#L1-L164) | `SignIn` and `SignUp` components | • Missing `VerifyOtp` screen (for post-signup 6-digit code entry).<br>• Missing `ForgotPassword` & `ResetPassword` screens.<br>• `SignIn` has no "Forgot password?" link. |
| [`frontend/src/App.jsx`](file:///home/devchan/Work/CodeRoom/frontend/src/App.jsx#L65-L122) | `authView` state only toggles `'signin'` and `'signup'` | • Needs states for `'verify-otp'` and `'forgot-password'`. |
