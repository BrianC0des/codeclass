# CodeRoom frontend

React + Vite SPA. Vanilla CSS, system fonts, no CDNs, no external scripts (works fully offline).

```
npm install
npm run dev     # http://localhost:5173, proxies /api -> http://127.0.0.1:8000
npm run build   # writes the static bundle to ../public/dist
```

Run the PHP side with `php -S 127.0.0.1:8000 -t public`. The built app calls `/api/*` same-origin with `credentials: 'include'`.

## API contract the frontend expects (src/api.js)

All JSON. Errors: non-2xx with `{ "error": "message" }`.

| Method | Path | Body / notes | Returns |
| --- | --- | --- | --- |
| POST | /register | first_name, middle_name?, last_name, email, password | `{user}` (or 2xx; the UI then logs in) |
| POST | /login | email, password | `{user}` with user_id, first_name, middle_name, last_name, email, role, is_admin |
| POST | /logout | | |
| GET | /me | | `{user}` |
| GET | /dashboard | by session role | student: rooms_joined, submitted, average_score, upcoming, challenges[{challenge_id, title, room_name, deadline, status, submission_id, final_score, feedback}]; professor: rooms, students, submissions, average_score, pending_count, pending_reviews[{submission_id, student_name, challenge_title, submitted_at, final_score}], high_activity[{submission_id, student_name, challenge_title, event_total}] |
| GET | /rooms | by role | `{rooms:[{room_id, name, join_code?, professor_name?, student_count?, challenge_count?}]}` |
| GET | /rooms/:id | | `{room:{...}, challenges:[{challenge_id, title, language, deadline, status?, submission_id?, final_score?, test_case_count?, submission_count?}]}` |
| POST | /rooms | name | |
| POST | /rooms/join | join_code | `{room:{room_id}}` |
| POST | /challenges | room_id, title, description, language (C++/Python/Java), deadline ("YYYY-MM-DD HH:MM:SS"), test_cases[{input, expected_output}] | |
| GET | /challenges/:id | student: creates the in_progress submission if missing | `{challenge:{..., room_id, test_cases?}, submission:{submission_id, code}}` |
| PUT | /submissions/:id | code (autosave) | |
| POST | /submissions/:id/submit | code; runs the grader | |
| GET | /submissions/:id | | `{submission:{challenge_title, language, student_name, code, status, final_score, submitted_at}, test_results:[{test_case_id, passed}], activity:[{event_type, event_count}], review:{feedback}}` |
| GET | /submissions?language=&status= | professor's rooms | `{submissions:[{submission_id, student_name, challenge_title, language, submitted_at, status, final_score}]}` |
| POST | /submissions/:id/review | final_score, feedback | |
| POST | /activity-log | submission_id, event_type, count | increments activity_logs counter by `count` (client batches/throttles before sending) |
| GET | /admin/overview | | students, professors, rooms, submissions |
| GET | /admin/users | | `{users:[{user_id, first_name, middle_name, last_name, email, role, is_admin}]}` |
| POST | /admin/users | professor fields + password + is_admin | |
| POST | /admin/users/:id/reset-password | password | |
| DELETE | /admin/users/:id | | |

Wherever the backend differs, change `src/api.js` and the field names in `src/screens/*`.
