# Phase 1 Documentation (`phase-1-auth`)

## New & Updated API Endpoints

| Method & Path | Payload | Description |
| :--- | :--- | :--- |
| `POST /api/register` | `{ first_name, middle_name, last_name, student_number, year_level, section, email, password }` | Validates `@wmsu.edu.ph` + unique `student_number`, creates unverified student, sends 6-digit OTP. |
| `POST /api/verify-email` | `{ email, code }` | Verifies 6-digit OTP (`verify_email`), sets `is_verified = 1`, logs student in. |
| `POST /api/resend-otp` | `{ email, purpose }` | Re-issues 6-digit OTP for `verify_email` or `reset_password`. |
| `POST /api/forgot-password` | `{ email, student_number }` | Verifies identity (email + Student ID for students) and sends 6-digit reset OTP. |
| `POST /api/reset-password` | `{ email, code, new_password }` | Verifies 6-digit reset OTP and updates `password_hash`. |
| `POST /api/change-password` | `{ current_password, new_password }` | Authenticated password change. |
| `POST /api/admin/users/:id/verify` | *(none)* | Admin 1-click verification override for offline LAN labs. |

## SMTP Configuration (`.env`)
```ini
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=your_email@gmail.com
SMTP_PASS=your_app_password
SMTP_FROM=noreply@wmsu.edu.ph
```
When `SMTP_USER` / `SMTP_PASS` are empty (local dev or offline LAN), OTPs are logged to `storage/logs/otp.log` and surfaced in a dev banner for immediate testing.
