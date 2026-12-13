# CodeRoom Product Contract

## Product

CodeRoom is an offline-first university CS/IT classroom, coding-lab, and assessment platform. It runs on a school's local PHP + MySQL + Docker server and is designed for campus labs where reliable LAN access matters more than cloud integrations.

## Users and jobs

- **Students:** Join institution-approved classes, read programming problems, write C++/Python/Java, run interactive programs with stdin/stdout, test against sample/custom cases, save drafts, and submit work.
- **Professors:** Create classes and challenges, define visible/hidden test cases and grading rubrics, monitor student activity, review submissions, provide feedback, and export grades.
- **School administrators / lab custodians:** Manage institutions, accounts, classes, imports, and the local server's operational setup.

## Product priorities

1. Correct institution and role boundaries; never silently move an account between schools.
2. Reliable offline/LAN operation without cloud-only dependencies.
3. A dependable coding workflow: clear problem statement, editor, interactive terminal, test results, autosave, and submission state.
4. Transparent grading: distinguish automatic test results from professor rubric assessment.
5. Fast, understandable classroom workflows for students and professors.

## UX and visual direction

- Preserve the current staging layout and its restrained, information-first visual language.
- Keep the crimson identity accent (`--brand`) for orientation and active location; use ink for primary actions. Semantic green, amber, and red communicate status only and must be paired with text.
- Use bundled IBM Plex Sans and IBM Plex Mono. Keep the interface compact enough for long lab sessions without making text cramped.
- Use cards only when grouping related information or actions. Prefer lists for collections and tables for comparing people or results.
- Add visual hierarchy through spacing, typography, subtle surface separation, and consistent states—not decorative gradients, glass effects, fake metrics, or repetitive card grids.
- Keep the coding workspace task-focused and preserve its split problem/editor/terminal workflow.

## Technical and deployment constraints

- Production must work on a local LAN without external CDNs, remote fonts, or cloud-only services.
- Preserve the existing PHP API, MySQL schema, Docker sandbox, role permissions, and offline-switch behavior unless a change is explicitly required and tested.
- Do not introduce SaaS checkout, fake subscription controls, placeholder data, or demo credentials into production.
- Keep secrets, local credentials, generated test artifacts, and machine-specific configuration out of commits.
- Responsive behavior must remain usable on desktop lab monitors, tablets, and narrow mobile screens.

## Guidance for AI coding agents

Before changing code, inspect the current implementation and trace the affected user flow. Prefer small, coherent changes over broad rewrites. Reuse existing components, CSS tokens, APIs, and permission checks. Do not assume a feature is missing without searching the codebase. Preserve working behavior and database compatibility. Add or update tests for behavior changes, run the relevant checks, inspect the final diff, and report any environment-specific verification that could not be performed.
