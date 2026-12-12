---
target: frontend/src/screens/Landing.jsx
total_score: 23
max_score: 40
na_heuristics: 
p0_count: 2
p1_count: 2
target_identity: "file:/home/devchan/Work/CodeRoom/frontend/src/screens/Landing.jsx"
target_fingerprint: "sha256:2bf823746526608fc0d504012462a9bed84528af91efc277da3f35d68ee87a5f"
target_path: /home/devchan/Work/CodeRoom/frontend/src/screens/Landing.jsx
timestamp: 2026-12-06T10-19-57Z
slug: frontend-src-screens-landing-jsx
---
Method: dual-agent (A: 82199aff-f82f-40d4-a6ee-26efe1561ce0 · B: 6d6cdb0b-0555-4fdc-9062-8a251717231c)

### Design Health Score

| # | Heuristic | Score | Key Issue |
|---|-----------|-------|-----------|
| 1 | Visibility of System Status | 3 | Fake-live `"All Computer Lab Clusters Operational"` pill on Landing; no LAN/offline indicator in shell topbar |
| 2 | Match System / Real World | 2 | `"Subscribe / Upgrade Plan"` and `"Visa, Mastercard, GCash, Maya"` (`Landing.jsx:244, 296`) clash with offline `.lic`/PO lab appliance |
| 3 | User Control and Freedom | 2 | Auth modal (`App.jsx:275`) lacks `Escape` dismissal; clicking backdrop can discard SignUp state |
| 4 | Consistency and Standards | 2 | Landing uses `#090d16` + `'DM Sans'` (`landing-auth.css:75`) vs `DESIGN.md` `'Newsreader'` + `#f6f7f9`; inline styles mixed in `Auth.jsx` |
| 5 | Error Prevention | 3 | `INSTITUTION_EMAIL_RE` (`Auth.jsx:7`) risks false-rejecting valid partner school domains |
| 6 | Recognition Rather Than Recall | 3 | Solid room badges and breadcrumbs; long room lists lack quick filter |
| 7 | Flexibility and Efficiency | 2 | Collapsible `72px` rail works well, but missing `Escape`/keyboard modal controls and footer uses non-focusable `<span>`s |
| 8 | Aesthetic and Minimalist Design | 2 | Authenticated shell is disciplined; `Landing.jsx` is bloated with SaaS pricing/feature sections and dead footer links |
| 9 | Error Recovery | 3 | Clear inline field errors; `ForgotPassword` (`Auth.jsx:539`) asks for `Student ID` without clarifying faculty/admin recovery |
| 10 | Help and Documentation | 1 | `.floating-help` `?` button (`App.jsx:544`) has no `onClick`; Landing footer help items (`L351-354`) are dead `<span>`s |
| **Total** | | **23/40** | **Acceptable — Significant improvements needed** |

### Design Specificity Verdict

**LLM assessment:** Split personality. The authenticated **Operate** shell (`App.jsx`, `layout.css`, `base.css`) is authored for a university CS lab—collapsible `260px`/`72px` dark `#10172a` rail, segmented `AY 2026-2027 | 1st Sem` term badge, and subject-coded `Enrolled`/`Teaching` room quick-jumps. The unauthenticated **Persuade** entry (`Landing.jsx`, `landing-auth.css`) still reads like a generic dark-mode cloud SaaS marketing page (`₱4,999` pricing tiers, `"Visa, Mastercard, GCash, Maya"`, `"All Computer Lab Clusters Operational"`), contradicting `PRODUCT.md` and `DESIGN.md`.

**Deterministic scan:** `impeccable detect --json frontend/src` exited `0` with `0` findings (`[]`, no false positives). Live HTTP + headless Chromium verification on `http://127.0.0.1:8000/` and `/#signin` returned `HTTP 200` for `/` and all 9 built JS/CSS chunks, rendered `20,914` / `23,257` bytes of DOM cleanly, and emitted zero console or network errors.

### Overall Impression
The authenticated workspace and lazy-loaded bundle architecture are solid for a 45-seat LAN lab, but the unauthenticated front door (`Landing.jsx`), production demo-role leaks (`App.jsx:474`, `Landing.jsx:343`), dead help controls, and broken mobile sidebar (`<=760px`) pull the experience down. Fixing those 4–5 structural issues will align the live UI with `PRODUCT.md` and `DESIGN.md`.

### What's Working
- **Code-split entry (`App.jsx:10-33`):** Unauthenticated visitors on `/` and `/#signin` never download `CodeMirror` (`615.73 kB`) or role workspaces (`Student`, `Professor`, `Admin`).
- **Collapsible icon-rail + room quick-jump (`App.jsx:383-457`):** Persisted `coderoom.sidebarCollapsed` state and direct room links cut navigation round-trips.
- **Zero-error static & live render:** `impeccable detect` is clean (`0` warnings) and headless Chromium renders both `/` and `/#signin` with zero console/network errors.

### Priority Issues
- **[P0] Production exposure of Demo Role Switchers & Prototype Controls**
  - **Why it matters:** `App.jsx:474-481` renders a `"Prototype view"` role `<select>` in the sidebar and `Landing.jsx:343-346` renders clickable role-switch spans in the footer without `import.meta.env.DEV` guards, violating `PRODUCT.md` and confusing students during live exams.
  - **Fix:** Wrap `.role-switch` (`App.jsx:474-481`) and footer demo role items (`Landing.jsx:343-346`) in `{import.meta.env.DEV && (...)}`.
  - **Suggested command:** `$impeccable harden`
- **[P0] Mobile/Narrow Viewport Sidebar Disappears With No Toggle**
  - **Why it matters:** At `<=760px`, `base.css:488-497` translates `.sidebar` offscreen (`translateX(-100%)`), `.profile` hides, and `App.jsx` never renders `.menu-btn` or `.side-overlay`, leaving mobile/tablet users with zero navigation. `landing-auth.css` also lacks `@media` breakpoints.
  - **Fix:** Wire a mobile drawer toggle + `.menu-btn` in `App.jsx` topbar, resolve the conflicting `layout.css:124` rule, and add responsive breakpoints in `landing-auth.css`.
  - **Suggested command:** `$impeccable adapt`
- **[P1] Commercial SaaS Copy & Dead Interactive Elements**
  - **Why it matters:** `Landing.jsx:181-316` still advertises `"Visa, Mastercard, GCash, Maya"` (`L296`) and SaaS pricing tiers, `Landing.jsx:351-354` has dead `<span>` links, and `App.jsx:544` renders a `.floating-help` `?` button with no `onClick` or `aria-label`.
  - **Fix:** Replace SaaS pricing/payment copy in `Landing.jsx` with offline `.lic`/PO lab deployment details, remove or wire dead footer spans, and wire `.floating-help` to a Lab Help/Shortcuts modal (or remove it).
  - **Suggested command:** `$impeccable clarify`
- **[P1] Auth Modal Accessibility & Viewport Overflow**
  - **Why it matters:** `.auth-modal-dialog` (`App.jsx:275-330`, `landing-auth.css:9-13`) lacks `role="dialog"`, `aria-modal="true"`, `Escape` dismissal, and `max-height` scrolling, while `max-width: 540px` cramps `SignUp` Step 1's 3-column grid.
  - **Fix:** Add `role="dialog" aria-modal="true"`, `Escape` key handler, `max-height: calc(100vh - 40px); overflow-y: auto`, and widen the dialog on `SignUp`.
  - **Suggested command:** `$impeccable harden`
- **[P2] Unbundled Font References & Design Token Drift**
  - **Why it matters:** `landing-auth.css:75, 347` and `base.css:406` reference `'DM Sans'`, `'JetBrains Mono'`, and `'Fira Code'`, which are unbundled in offline mode and drift from `DESIGN.md`.
  - **Fix:** Align `landing-auth.css` and `.modal-head h2` with `DESIGN.md` tokens (`system-ui`, `'Newsreader'`, `ui-monospace`).
  - **Suggested command:** `$impeccable polish`

### Persona Red Flags
**Jordan (First-Timer Freshman):** Opens `/` in a lab exam and hits SaaS pricing (`₱4,999/mo`) and `"Visa, Mastercard, GCash, Maya"` instead of a direct lab portal; Step 1 of `SignUp` shows 7 fields simultaneously, and Step 2 demands email OTP in an offline LAN lab.
**Alex (Power User Professor):** Sees a `"Prototype view"` dropdown in the sidebar (`App.jsx:474`) in production, cannot dismiss the Auth modal with `Escape`, and hits dead `<span>` footer links.
**Sam (Accessibility-Dependent):** Auth modal lacks `role="dialog"` / `aria-modal="true"` / `Escape`, `.floating-help` (`App.jsx:544`) is an unlabeled dead button, and footer actions use non-focusable `<span>` elements.

### Minor Observations
- `Landing.jsx:1-3` imports unused `Modal, Field, Alert` and `api`.
- `ForgotPassword` (`Auth.jsx:539`) asks for `Student ID` without clarifying what faculty/admins should enter.
- `.sidebar` `overflow: hidden` (`base.css:100`) can clip focus outlines on nav buttons.

### Questions to Consider
- Why is `/` a multi-screen SaaS marketing page instead of a focused Lab Portal entry with an optional licensing link?
- In an air-gapped LAN lab, how should freshmen verify accounts if SMTP OTP isn't reachable?
- Should `.floating-help` open a Lab Shortcuts & Compiler Hints guide, or be removed?
