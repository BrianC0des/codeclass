# CodeRoom product redesign

This document records the repository-backed UX architecture and implementation rules for the indigo redesign. It is intentionally limited to capabilities present in the application and API.

## 1. Product audit

### Implemented surfaces

- Public landing page, sign in, student registration, email verification and password recovery.
- Role-aware application shell with persistent URLs and responsive navigation.
- Student classes, to-do states, classroom announcements, roster, challenges, coding workspace, results and settings.
- Professor classes, classroom announcements, roster, challenge builder, hidden/visible test cases, rubric builder, submissions, live monitor, review and settings.
- Administrator overview, audit log, users, CSV/JSON import and export, professor creation, schools and settings.
- Full-window CodeMirror workspace with autosave, anti-cheating telemetry, draggable panes, interactive terminal, sequential input, custom test cases, compiler hints and one-attempt submission.

### Existing reusable system

- Shared primitives in `frontend/src/components.jsx`: buttons through CSS classes, fields, alerts, badges, modal/confirm flows, pagination, page headers, menus, loading and empty states.
- Shared class, post, test-case, rubric, split-pane and terminal components.
- Plain CSS tokens and components in `frontend/src/styles/app.css`; workspace-specific styling in `frontend/src/styles/workspace.css`.
- Offline IBM Plex Sans/Mono and Lucide icons bundled through npm.

### Primary UX problems addressed

1. The existing crimson brand, light sidebar and dark primary buttons conflict with the original indigo identity requested for this redesign.
2. Student home lists classes before urgent work, weakening “what should I do next?” hierarchy.
3. Professor home reduces waiting reviews to a count and secondary button instead of presenting the review queue.
4. Classroom tabs use role-specific terminology (“Challenges”, “Announcements”, “Students”) rather than one predictable Stream/Classwork/People/Grades model.
5. The top bar provides term controls but little location context.
6. Several responsive rules shrink desktop patterns rather than increasing touch targets and deliberately restructuring dense controls.

## 2. UX architecture

### Student

- **Classes**: due next, missing work, enrolled classes, recently graded.
- **To-do**: To do, Missing, Submitted.
- **Class**: Stream, Classwork, People, Grades.
- **Challenge**: problem and rubric alongside editor, terminal and tests.
- **Result**: score, rubric, test outcomes and professor feedback.
- **Archived classes**, **Settings**.

### Professor

- **Classes**: waiting review queue, activity summary, managed classes.
- **Submissions**: searchable/filterable review queue and history.
- **Class**: Stream, Classwork, People, Grades, Live monitor.
- **Challenge builder**: Problem, Test cases, Grading.
- **Review**: code and execution evidence beside rubric scoring and feedback.
- **Archived classes**, **Settings**.

### Administrator

- **Overview**: institutional totals and real audit activity.
- **People**: search, filters, import/export, verification, editing, password reset and removal.
- **Schools**: domain ownership, plan metadata, limits and status.
- **Settings**: profile, password and institutional term controls where authorized.

## 3. Responsive behavior

- **Desktop (content supports 900px+)**: fixed sidebar, wide tables, side-by-side forms and persistent review grading panel.
- **Tablet (600–900px)**: drawer navigation, single-column content, static review panel and stacked workspace sections.
- **Mobile (below 600px)**: 44px controls, one-column forms, horizontally scrollable tabs, wrapped list metadata, table scrolling and single-column test-case comparisons.

## 4. Implementation and prototype map

The coded product is the implementation-ready prototype:

- Shared tokens and components correspond to a Figma **Design System** page.
- `App.jsx` and shell CSS correspond to **Application Shell**.
- `screens/student/*`, `screens/professor/*` and `screens/Admin.jsx` correspond to role experience pages.
- `ChallengeEditor.jsx` and `workspace.css` correspond to **Coding Workspace**.
- CSS media queries correspond to **Responsive Layouts**.
- Existing hash routes, dialogs, tabs and workspace interactions correspond to **Interactive Prototypes**.

If a separate Figma file is produced, use the requested ten-page structure and mirror these names and component variants rather than inventing a second system.
