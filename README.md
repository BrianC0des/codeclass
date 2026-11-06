# CodeClass (CodeRoom)

> A lightweight classroom code management and auto-grading web system designed for programming classes, featuring offline school laboratory support and automated Docker-sandboxed grading.

---

## Features

- **Multi-Role Support**: Student, Professor, and Administrator permissions.
- **Join-Code Rooms**: Professors create rooms; students enroll via join codes.
- **In-Browser Code Editor**: CodeMirror editor with syntax support for C++, Python, and Java.
- **Docker-Sandboxed Auto-Grader**: Safe offline evaluation of student submissions against configurable test cases.
- **Academic Term Management**: Dynamic school year, semester, year level, and section filtering.
- **Anti-Cheating Telemetry**: Copy/cut/paste restrictions with tab-switch activity tracking.
- **Zero-CDN Architecture**: Fully bundled offline SPA with self-contained assets for isolated computer labs.

---

## Tech Stack

- **Backend**: Plain PHP (PDO, RESTful routing, native sessions)
- **Frontend**: React 18 + Vite (bundled to `public/dist/`)
- **Database**: MySQL 8.4 (Docker or native)
- **Grader**: Docker sandboxed container runner with CPU & memory caps

---

## Getting Started

### 1. Database Setup

Copy the example environment file:
```bash
cp .env.example .env
```

Start the MySQL container:
```bash
docker compose up -d
```

Import the database schema:
```bash
mysql -h 127.0.0.1 -u root -p coderoom < db/schema.sql
```

*(Optional)* Seed an admin account:
```bash
php scripts/seed_default_admin.php
```

### 2. Run Backend Server

```bash
php -S 127.0.0.1:8000 -t public
```

### 3. Frontend Development (Optional)

If modifying frontend source files:

```bash
cd frontend
npm install
npm run dev      # Local Vite dev server on localhost:5173
npm run build    # Compiles bundle directly to ../public/dist
```

---

## License

MIT
