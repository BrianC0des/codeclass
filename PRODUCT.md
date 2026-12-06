# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

1. **CS/IT Students (Freshman–Senior):** Write, dry-run, and submit C++, Python, and Java lab exercises and timed practical exams on campus lab PCs or personal laptops. Need clear problem specs, stdin/stdout testing, plain-English compiler hints, and reliable draft autosave.
2. **Professors / Instructors:** Manage multi-section rooms (BSCS, BSIT, ACT-AD, ACT-NT), author challenges with visible/hidden test cases and 100-pt rubrics, monitor live lab progress, batch-approve 100% passes, and export registrar-ready CSV grades.
3. **Lab Custodians / Department Admins:** Operate the local LAN server (`offline_mode`), manage faculty/student accounts, import registrar rosters via CSV, and activate institutional `.lic` / PO licenses.

## Product Purpose

CodeRoom is an offline-first university computer science laboratory auto-grader and classroom manager. Success means a 45-seat lab runs timed C++/Python/Java practical exams over local LAN with zero internet dependency, instant Docker-sandboxed grading, and minimal professor grading overhead.

## Positioning

Unlike cloud-only competitive coding platforms or commercial SaaS LMS clones, CodeRoom runs 100% self-contained on a local PHP + MySQL + Docker LAN server (zero external CDNs or web fonts), supports hybrid test-case + criterion-rubric grading, and includes beginner-friendly compiler hints.

## Surfaces & Entry

- **Unauthenticated Entry:** Public Landing page (`Landing.jsx`) explaining the CS Lab platform, with modal Sign In / 2-step Student Sign Up / OTP Verification (`Auth.jsx`).
- **Authenticated Workspaces:** Role-scoped SPA (`Student`, `Professor`, `Admin`) behind lazy-loaded routes with a collapsible sidebar (`260px` / `72px`).

## Constraints & Commitments

- **Zero External Assets:** No external CDNs, Google Fonts, or cloud-only dependencies in production builds (`public/dist/`).
- **Primary Viewport:** Desktop/laptop lab monitors (`1280px+`) first, with functional responsive support for smaller viewports.
- **No Commercial SaaS Theater:** No credit-card/e-wallet checkout forms; institutional activation uses offline `.lic` keys or university POs.
- **Dev-Only Demo Launchers:** Quick prototype launchers and demo credentials are gated behind `import.meta.env.DEV`.
