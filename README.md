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


---

## CC104 Information Management — Individual Project Final Defense Rubric

Use this rubric to assess CodeRoom's readiness for the individual project final defense. The criteria and weights below follow the instructor-provided rubric.

### Evaluation Criteria and Weights

| # | Criterion | Weight | Evidence to prepare |
|---:|---|---:|---|
| 1 | Conceptual Data Model (ERD) | 15% | Complete ERD showing entities, attributes, relationships, cardinalities, and business rules. |
| 2 | Logical Design and Normalization | 15% | Relational schema, primary/foreign keys, relationship mapping, and explanation of normalization decisions. |
| 3 | Physical Database Implementation | 15% | Executable SQL schema, appropriate data types and constraints, indexes/views where needed, and evidence that the database can be created and used. |
| 4 | SQL Queries and Transactions | 15% | Correct and efficient SQL queries, joins, aggregations, and transaction handling, including commit/rollback where appropriate. |
| 5 | Database Security and Access Control | 10% | Role-based access, authentication, password protection, restricted database privileges, and safe query handling. |
| 6 | Application Functionality and Integration | 15% | Working application modules integrated with the database; demonstrate validated input, CRUD operations, and error handling. |
| 7 | User Interface and Usability | 5% | Clear, consistent, responsive interface with usable navigation, forms, and readable reports. |
| 8 | Documentation and Defense | 10% | Complete project documentation, business rules, ERD, relational schema, data dictionary, SQL script, and ability to explain and defend design decisions. |
| | **Total** | **100%** | |

### Performance Levels

| Rating | Score | General meaning |
|---|---:|---|
| Excellent | 4 | Complete, correct, and well-implemented; meets the criterion fully. |
| Good | 3 | Correct overall, with only minor issues that do not significantly affect the design or operation. |
| Satisfactory | 2 | Partially meets the criterion; some important issues or omissions remain. |
| Needs Improvement | 1 | Major weaknesses, missing elements, or incomplete implementation. |
| Unsatisfactory | 0 | Missing, unusable, or does not meet the criterion. |

### Score Calculation and Passing Requirement

- **Weighted score:** add `rating × criterion weight` for all eight criteria. Use weights as decimal fractions (for example, 15% = 0.15).
- **Maximum weighted score:** 4.00.
- **Project rating percentage:** `(total weighted score ÷ 4.00) × 100`.
- **Passing requirement:** 60%.

### Final Defense Readiness Checklist

- [ ] Final documentation is complete and matches the version of the project being demonstrated.
- [ ] Conceptual ERD is included and its entities, attributes, relationships, and cardinalities can be explained.
- [ ] Relational schema and normalization decisions can be explained.
- [ ] SQL schema/script is available and the database can be created successfully.
- [ ] Required queries and transaction behavior can be demonstrated.
- [ ] Authentication, roles, permissions, and database access restrictions can be demonstrated.
- [ ] Core application modules work and are integrated with the database.
- [ ] Input validation and error handling can be demonstrated.
- [ ] Interface and usability can be demonstrated at the intended screen sizes.
- [ ] Complete source code is available.
- [ ] Running system is ready for the live demonstration.

> **Audit note:** This section records the evaluation criteria and preparation checklist. Checking an item here does not itself prove that CodeRoom satisfies it; verify each item against the actual implementation and defense evidence.
