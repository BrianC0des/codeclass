# Phase 1 Implementation Plan: Authentication & Forgot Password (`phase-1-auth`)

> **🔴 HARD GATE**: Execution waits for explicit user approval of this plan.

---

## Architecture Overview (Online Setup + Offline LAN Lab Ready)

```mermaid
flowchart TD
    subgraph Online ["Phase A: Online Sign-Up & Forgot Password (At Home / Mobile Data)"]
        A["Student Signs Up (Name, Student ID, Email, Password)"] --> B["DB: Unique Student ID & Email Check"]
        B --> C["Generate 6-Digit OTP (10m expiry) + Send via SMTP"]
        C --> D["Student Enters 6-Digit OTP on Verify Screen"]
        D --> E["Account Marked is_verified = 1"]
    end

    subgraph OfflineLab ["Phase B: Offline LAN Lab Session (Zero Internet)"]
        E --> F["Student Connects to Lab LAN (192.168.x.x:8000)"]
        F --> G["Logs In with Email + Password (Local MySQL Verification)"]
        H["Forgot Password / Unverified in Offline Lab?"] --> I["Prof/Admin Clicks 'Approve' or 'Issue Reset Code' in Dashboard"]
    end
```

---

## Milestone 1.1 — Improve Authentication (Identity Verification & Hardening)

### 1.1.1 Database Schema Migration (`db/schema.sql` + `scripts/migrate_phase1_auth.php`)
Update `users` table (and provide an idempotent migration script so existing seeded data is preserved):
- `UNIQUE KEY uq_users_student_number (student_number)` — prevents two accounts from sharing the same Student ID (`2023-01001`).
- `is_verified TINYINT(1) NOT NULL DEFAULT 0` — `1` for verified students and all professors/admins.
- `otp_code VARCHAR(64) NULL` — stores hashed 6-digit OTP code.
- `otp_purpose ENUM('verify_email', 'reset_password') NULL`
- `otp_expires_at DATETIME NULL`
- `failed_login_attempts TINYINT UNSIGNED NOT NULL DEFAULT 0`
- `locked_until DATETIME NULL`

### 1.1.2 SMTP / Mailer Helper (`src/mailer.php`)
- Lightweight zero-dependency PHP SMTP/mail helper configured via `.env`:
  - `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`
  - **Lab / Dev Fallback**: When `APP_ENV=local` or SMTP is unreachable (offline LAN), logs the 6-digit OTP to `storage/logs/otp.log` and makes it visible to Admin/Professor in the dashboard so offline lab testing never blocks.

### 1.1.3 Backend Auth Endpoints (`src/auth.php` & `src/routes/auth_routes.php`)
1. **Session Hardening (`src/auth.php`)**:
   - Call `session_regenerate_id(true)` inside a new `login_user(array $user)` helper.
   - In `current_user()`, refresh user status from `users` table once per request to ensure deleted or unverified accounts are immediately invalidated.
2. **Registration with OTP (`POST /api/register`)**:
   - Validate format of `student_number` (e.g. `YYYY-NNNNN`) and check uniqueness of both `email` and `student_number`.
   - Create user with `is_verified = 0`, generate 6-digit OTP (`random_int(100000, 999999)`), store hash with 10-minute expiry (`otp_purpose = 'verify_email'`), and send via `send_otp_email()`.
   - Return `{ requires_verification: true, email: $email }` (HTTP 201).
3. **Verify Email OTP (`POST /api/verify-email`)**:
   - Accepts `{ email, code }`.
   - Checks `otp_purpose === 'verify_email'`, `otp_expires_at > NOW()`, and `password_verify($code, $otp_code)`.
   - Sets `is_verified = 1`, clears OTP columns, calls `login_user()`, and returns `{ user }`.
4. **Resend OTP (`POST /api/resend-otp`)**:
   - Accepts `{ email, purpose }`, rate-limited to 1 request per 60 seconds.
5. **Login Hardening (`POST /api/login`)**:
   - Check `locked_until`: if active, return HTTP 429 (`Too many failed attempts. Try again in X minutes.`).
   - On bad password: increment `failed_login_attempts`; if `>= 5`, set `locked_until = NOW() + INTERVAL 5 MINUTE`.
   - On valid password: reset `failed_login_attempts = 0`.
   - If `is_verified === 0`: generate/send a fresh verification OTP and return `{ requires_verification: true, email }` (HTTP 403) so the UI automatically transitions to the OTP screen.
6. **Offline Lab Fallback (`POST /api/admin/users/:id/verify`)**:
   - Allows Admin/Professor to manually approve (`is_verified = 1`) a student in the classroom if they registered offline.

---

## Milestone 1.2 — Proper Forgot Password & Self-Service Password Change

### 1.2.1 Forgot & Reset Password Endpoints (`src/routes/auth_routes.php`)
1. **`POST /api/forgot-password`**:
   - Accepts `{ email, student_number }` (requiring `student_number` for students adds a second factor of identity check!).
   - Generates a 6-digit OTP with `otp_purpose = 'reset_password'` and 10-minute expiry.
   - Sends OTP via email (online) and records it for Admin/Professor lookup (offline LAN fallback).
   - Always returns generic `{ message: 'If matching account exists, a 6-digit reset code was sent.' }`.
2. **`POST /api/reset-password`**:
   - Accepts `{ email, code, new_password }`.
   - Verifies `otp_purpose === 'reset_password'`, expiry, and OTP hash.
   - Validates `strlen($new_password) >= 8`.
   - Updates `password_hash`, clears OTP and lockout fields, and marks `is_verified = 1`.
3. **`POST /api/change-password`** (Authenticated users):
   - Accepts `{ current_password, new_password }` so logged-in students/professors can update their password anytime.

### 1.2.2 Frontend Auth Screens (`frontend/src/screens/Auth.jsx` & `frontend/src/App.jsx`)
1. **`VerifyEmailScreen`**:
   - Clean 6-digit OTP input box with countdown timer, "Resend code" button, and instructions for both online (check email) and offline lab (ask professor to approve).
2. **`ForgotPasswordScreen`**:
   - **Step 1**: Enter Email + Student ID (optional for professors) → Request 6-digit reset code.
   - **Step 2**: Enter 6-digit code + New Password + Confirm Password → Reset & redirect to Sign In.
3. **`ManageUsers` Enhancement (`frontend/src/screens/Admin.jsx`)**:
   - Show `Verified` / `Pending OTP` badge per user.
   - Add 1-click **"Verify now"** action in user menu for offline lab approval.

---

## Verification Checklist
- [ ] Run `php scripts/migrate_phase1_auth.php` and verify `users` table schema.
- [ ] Test duplicate `student_number` registration → must fail with clear 400 error.
- [ ] Test student sign-up → transitions to 6-digit OTP verification → verifies and logs in.
- [ ] Test 5 wrong passwords on `/api/login` → 6th attempt returns 429 lockout.
- [ ] Test Forgot Password flow (request code → verify code + set new password → login with new password).
- [ ] Run `npm run build` in `frontend/` and verify zero CDN links for offline LAN readiness.
