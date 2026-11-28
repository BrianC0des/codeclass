# CodeRoom: Comprehensive System Audit, User Gap Analysis & Technical Roadmap

> Documented on: 2026-11-24  
> Purpose: Full architectural review, catalogue of AI-generated slops and vulnerabilities, real-world user persona gap analysis, and the prioritized roadmap to transform CodeRoom into an authentic, production-grade offline/online classroom auto-grader.

---

## 1. Executive Summary: Resolving the Identity Crisis

CodeRoom currently suffers from a split personality:
1. **The Intended Core System:** A rugged, resilient, offline-first programming auto-grader and classroom manager designed for university computer science laboratories (such as Western Mindanao State University) running on local LAN servers (e.g. Raspberry Pi or desktop host) without internet access.
2. **The Hallucinated AI Slop:** A Silicon Valley B2B SaaS clone with multi-tier subscription models, fake credit card CVV validation gates, 2,500px monolithic forms, and punitive anti-cheat banners that treat freshmen like criminals.

**The Decision:** Strip away the artificial SaaS theater (credit card forms, simulated payment gateways) and double down on real educational workflows: multi-section management, live lab proctoring, rapid challenge authoring, helpful compiler diagnostics, and offline campus licensing.

---

## 2. Real-World Personas & Experience Gaps

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                        CODEROOM REAL-WORLD PERSONAS                         │
├─────────────────────┬──────────────────────┬────────────────────────────────┤
│ 1. Novice Student   │ 2. The Professor     │ 3. The Lab Custodian / TA      │
│ (Freshman / BSCS)   │ (150+ students)      │ (Running offline LAN server)   │
│ Panics at compiler  │ Overworked, needs    │ Old hardware, no internet,     │
│ errors & hostile UX │ batch actions & CSV  │ needs dead-simple reliability  │
└─────────────────────┴──────────────────────┴────────────────────────────────┘
```

### Persona A: The 1st-Year Programming Student (Freshman / BSCS / BSIT)
* **Mindset:** Anxious, learning programming syntax (C++, Python, Java) for the first time. Unfamiliar with `stdin`, `stdout`, or compiler exit codes.
* **Current Gap:**
  * Met with intrusive popups ("Copy disabled! Tab switch logged! Offline Guard Active!").
  * Raw compiler errors (`g++` or `javac`) dump 40 lines of cryptic template/syntax stack traces without pointing out the exact line or giving actionable hints.
  * No scratchpad or practice sandbox to try small code snippets before taking a graded assessment.
  * Drafts were tethered to `localStorage` on a single desktop; if a lab computer reboots or crashes, their code is lost.

### Persona B: The Overworked Professor (Teaching 3–4 Sections, 150–200 Students)
* **Mindset:** Needs speed, clarity, and automation. Has 40 minutes between lectures and cannot spend 8 hours grading 160 submissions individually.
* **Current Gap:**
  * **The 2,500px Form Tax:** Creating a challenge requires scrolling through Title, Description, Deadline, Language, Test cases (Input, Output, Hidden toggles), and 4 custom Rubric criteria on a single endless page.
  * **No Section Isolation:** If Section 2A takes a quiz on Monday morning, Section 2B (taking it on Tuesday afternoon) gets the answers leaked because challenges cannot be scheduled per section.
  * **Review Fatigue:** Reviewing requires clicking 160 individual modal dialogs instead of 1-click batch approving all 100% test-pass submissions.
  * **Missing Registrar Export:** Cannot export grades matching the university registrar's official gradebook template (Midterm Lab 1, Lab 2, Total).

### Persona C: The Teaching Assistant / Lab Proctor
* **Mindset:** Walking around the 45-seat computer laboratory during a 2-hour practical exam.
* **Current Gap:**
  * **Zero Real-Time Awareness:** No live monitor showing who is currently logged in, who has started coding, who has 0/5 tests passing and is stuck, or who has experienced abnormal tab switching.

### Persona D: Department Head & Offline Lab Custodian
* **Mindset:** Manages laboratory infrastructure, server hardware, semester rollover, and compliance.
* **Current Gap:**
  * Fake SaaS checkout requiring credit card numbers and CVVs instead of government/university procurement mechanisms (Official Receipts, Purchase Orders, Offline `.lic` license files).
  * Missing 1-click Academic Year and Semester archiving.

---

## 3. Technical Audit: Discovered Vulnerabilities & AI Slops (Repaired)

| Vulnerability / Flop | Location | Severity | Description | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Universal Account Takeover** | `src/routes/auth_routes.php:166` | **CRITICAL** | If an account was verified, hitting `/api/verify-email` with any 6-digit code automatically logged into the account without password check. | **FIXED** (Rejects verified users, forces password login) |
| **Unauthenticated Billing & License Leak** | `src/routes/admin_routes.php:25` | **HIGH** | Subscription and checkout endpoints were placed before `require_admin()` guard, exposing all tenant license keys, receipts, and contact details anonymously. | **FIXED** (Guarded with `require_admin()` and `require_auth()`) |
| **Submission Room Bypass** | `src/routes/submission_routes.php:105` | **HIGH** | Students could submit code to challenges in rooms they were never enrolled in because `c.room_id` was not checked against enrollments. | **FIXED** (Enrollment check enforced before submission) |
| **Password Reset OTP Exfiltration** | `src/routes/auth_routes.php:26` | **HIGH** | `issue_user_otp()` returned `dev_otp_hint` in the JSON response whenever SMTP was unconfigured, letting anyone reset any account's password. | **FIXED** (Restricted strictly to offline student registration) |
| **DDL Query on Every Request** | `src/routes/room_routes.php:30` | **PERFORMANCE** | Every request executed `SHOW COLUMNS FROM rooms LIKE 'is_archived'` and an `ALTER TABLE` call at runtime because the schema was incomplete. | **FIXED** (Added `is_archived` to `db/schema.sql` and removed runtime DDL) |
| **Silent Dry-Run Failures** | `src/routes/challenge_routes.php` & `Student.jsx` | **HIGH** | Backend returned `{results, passed, total}` while frontend expected `{test_results, all_passed, compile_error}`, swallowing all compiler errors. | **FIXED** (Standardized payload & built `ConsoleTerminal.jsx`) |
| **Frontend Runtime Crash** | `frontend/src/screens/Student.jsx:629` | **MEDIUM** | State was renamed to `terminalResult` but handler called `setDryRunResult()`, crashing React with an unhandled reference error. | **FIXED** (Unified to `dryRunResult`) |
| **Hardcoded Editor Height** | `frontend/src/components/CodeEditor.jsx:31` | **UX** | Hardcoded `height: 420px` created double scrollbars and squeezed test output. | **FIXED** (Changed to `100%` flex height) |
| **Unsanitized Exception Messages** | `public/index.php:8` | **INFO LEAK** | Exceptions printed raw PDO errors and filesystem paths in 500 JSON responses. | **FIXED** (Logged to server error log; sanitized message in output) |

---

## 4. UI/UX "Mega-Form" Flaws: Analysis & Redesign Blueprint

### 4.1 The Subscription Modal (`SubscriptionModal.jsx`)
* **Problem:** 15+ input fields crammed in a single vertical scroll modal (Tiers, Monthly/Annual switch, 4 Institution fields, 3 Payment tabs, 5 Card fields, Summary box, Receipt). Demands card CVV and billing zip code for an offline school lab demo with a fake `setTimeout` gateway.
* **Redesign:** 
  * Replace with **"Campus License & Institutional Setup"** wizard.
  * In `offline_mode`: 1-Click "Activate Local Laboratory License" or upload offline `.lic` key.
  * In online mode: 3-step wizard (`[Plan Tier] → [School Info] → [University PO / Payment] → [Receipt & License Key]`).

### 4.2 Student Registration (`Auth.jsx`)
* **Problem:** 11-field form wall on a single screen. High cognitive load; failure on one field produces multiple errors across the entire form.
* **Redesign:**
  * **Step 1: Academic Identity:** First Name, Middle Name, Last Name, Student ID (`2023-01234`), Program, Year Level, Section.
  * **Step 2: Account Security:** `@school.edu.ph` institutional email, Password, Terms agreement.
  * **Step 3: Verification:** Clean 6-digit OTP entry card with clear expiration timer.

### 4.3 Professor Challenge Creation (`Professor.jsx`)
* **Problem:** 2,500px vertical page combining three distinct tasks: Problem specification, Test case design (with AI generator modal), and Multi-criterion Rubrics.
* **Redesign:** 3-Tab Studio:
  * `[ Tab 1: Problem Specs ]`: Title, Problem Statement, Allowed Language, Target Section, Deadline.
  * `[ Tab 2: Test Cases ]`: Card-based list distinguishing Sample (visible) from Sealed (hidden) tests with 1-click AI generation.
  * `[ Tab 3: Grading Rubric ]`: Rubric criteria with a live 100-point progress bar and a "Preview as Student" toggle.

---

## 5. Prioritized Actionable Roadmap

### Phase 1: UX Form De-cluttering & Wizardization
- [ ] Refactor `SubscriptionModal.jsx` into a clean 3-step progressive wizard; remove mock CVV friction for academic users.
- [ ] Split `Auth.jsx` student registration into 2 guided steps (Academic Info → Credentials & OTP).
- [ ] Convert `CreateChallenge` in `Professor.jsx` from a 2,500px monolith into a clean 3-tab assignment studio (`Specs` | `Test Cases` | `Rubric`).

### Phase 2: Professor Classroom & Section Controls
- [ ] Add Section-based challenge assignment (e.g. assign challenge only to `BSCS 2A` or schedule staggered release times).
- [ ] Build a **Live Lab Monitor**: real-time classroom dashboard showing student status (Not Started / In Progress / 3 of 5 Passed / Submitted / Flagged for Tab Switches).
- [ ] Add **1-Click Batch Grading** for submissions that scored 100% on automated tests.
- [ ] Add **Official Registrar CSV Export** formatting grades by Section, Student ID, and Assignment.

### Phase 3: Student Learning & Guidance Experience
- [ ] Add friendly compiler error translation (highlighting syntax errors with plain-English tips rather than raw compiler dump).
- [ ] Provide an un-graded **"Code Playground / Scratchpad"** tab so students can test ideas without opening a timed challenge.
- [ ] Ensure draft auto-saving synchronizes to the server database continuously so a crashed lab PC doesn't destroy student work.

### Phase 4: Institutional Management & Offline Lab Operations
- [ ] Implement Academic Term & Semester Rollover (archive old classes while preserving past student transcripts).
- [ ] Add Batch Student Import via university registrar CSV.
- [ ] Implement Offline LAN Key Verification for standalone campus lab deployments.
