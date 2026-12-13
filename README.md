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

*(Optional)* Seed an admin account. Its random password is shown once:
```bash
php scripts/seed_default_admin.php
```

### 2. Run Backend Server

For local single-user development:
```bash
php -S 127.0.0.1:8000 -t public
```

### 3. Offline Classroom / LAN Switch Deployment

Use the `./coderoom` CLI for one-command setup and startup:

1. **First-time setup (while online, so Docker images can be pulled):**
   ```bash
   ./coderoom setup
   ```
   This configures `OFFLINE_MODE=true` in `.env`, pulls `mysql:8.4`, `gcc:13`, `python:3.12-alpine`, and `eclipse-temurin:21-jdk`, starts MySQL, imports `db/schema.sql`, and seeds the default admin.

2. **Verify offline readiness anytime:**
   ```bash
   ./coderoom check
   ```

3. **Start the multi-worker LAN server** (auto-initializes DB/env if needed and binds to `0.0.0.0:8080` with 24 concurrent PHP workers):
   ```bash
   ./coderoom start
   ```
   - **If you have a router/DHCP or static IPs already set:** just run `./coderoom start`.
   - **If you are using an unmanaged switch with NO router:** pass your Ethernet interface name (e.g. `enp3s0` or `eth0`) to auto-assign `192.168.10.1/24`, start `dnsmasq` DHCP for students, and start the server in one command:
     ```bash
     ./coderoom start --switch <ETH_IFACE>
     ```

### 4. Frontend Development (Optional)

If modifying frontend source files:

```bash
cd frontend
npm install
npm run dev      # Local Vite dev server on localhost:5173
npm run build    # Compiles bundle directly to ../public/dist
```

### 5. Tests

Both suites rebuild a separate `coderoom_test` database and never touch `coderoom`. MySQL and the three compiler images must be available.

```bash
php tests/api_test.php              # API and grader
cd frontend && npm run test:e2e     # build, then browser tests at three screen sizes
```

---

Also: `php tests/install_test.php` (fresh install and restarts) and `php tests/sandbox_test.php` (runner isolation).

## License

MIT
