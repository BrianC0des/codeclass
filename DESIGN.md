---
name: CodeRoom
description: Offline-first university CS/IT laboratory auto-grader and classroom manager
colors:
  ink: "#18202f"
  heading-ink: "#151c2a"
  muted: "#687183"
  line: "#e5e7ed"
  surface: "#ffffff"
  canvas: "#f6f7f9"
  sidebar-bg: "#10172a"
  indigo: "#4f46e5"
  indigo-dark: "#4038c9"
  indigo-soft: "#eeedff"
  success: "#16805b"
  success-soft: "#e9f7f1"
  warning: "#a66108"
  warning-soft: "#fff5df"
  danger: "#c43d4f"
  danger-soft: "#fff0f2"
typography:
  display:
    fontFamily: "Newsreader, Georgia, serif"
    fontSize: "32px"
    fontWeight: 700
    lineHeight: 1.15
    letterSpacing: "-0.02em"
  body:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "normal"
  label:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
    fontSize: "12px"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "0.1em"
rounded:
  sm: "8px"
  md: "10px"
  lg: "12px"
  xl: "16px"
  pill: "999px"
spacing:
  xs: "6px"
  sm: "12px"
  md: "18px"
  lg: "24px"
  xl: "28px"
components:
  button-primary:
    backgroundColor: "{colors.indigo}"
    textColor: "{colors.surface}"
    rounded: "{rounded.sm}"
    padding: "0 16px"
    height: "40px"
  button-primary-hover:
    backgroundColor: "{colors.indigo-dark}"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "#30384a"
    rounded: "{rounded.sm}"
    padding: "0 16px"
    height: "40px"
  card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    padding: "20px 24px"
---

## Overview

CodeRoom is an offline-first academic CS/IT laboratory and coding exam platform. Its UI operates in **Operate** mode for Student, Professor, and Admin workspaces (high-scanability tables, split code editor + terminal, collapsible 72px/260px dark navigation rail) and **Persuade** mode on the unauthenticated Landing surface.

## Colors

- **Primary Accent:** `--indigo` (`#4f46e5`, hover `--indigo-dark` `#4038c9`, soft tint `--indigo-soft` `#eeedff`) reserved for primary CTAs, active navigation states, and score highlights.
- **Neutrals:** `--canvas` (`#f6f7f9`) app background, `--surface` (`#ffffff`) cards/modals, `--ink` (`#18202f`) primary text, `--muted` (`#687183`) secondary text, `--line` (`#e5e7ed`) 1px hairlines.
- **Navigation Shell:** Deep slate `#10172a` fixed sidebar (`260px` expanded, `72px` collapsed icon-rail).
- **Semantic Status:** `--success` (`#16805b` / `#e9f7f1`), `--warning` (`#a66108` / `#fff5df`), `--danger` (`#c43d4f` / `#fff0f2`).

## Typography

- **Zero External Web Fonts:** Offline LAN builds must never depend on Google Fonts or external CDNs (`vite.config.js`).
- **Display Headings:** `'Newsreader', Georgia, serif` at `32px` (`-0.02em` tracking) for `.page-head h1`, `.challenge-top h1`, and `.auth-copy h1`.
- **UI & Code:** System sans stack (`system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif`) at `15px` base; monospace in CodeMirror and `ConsoleTerminal`.

## Layout

- **App Shell:** Fixed left `.sidebar` (`260px` / `72px` collapsed) + `.app-main` with sticky `62px` `.topbar` and `.main-content` (`24px 28px 40px` padding).
- **Modular CSS (`frontend/src/styles/`):** `base.css`, `layout.css`, `components.css`, `terminal.css`, `pages/landing-auth.css`, `pages/workspace.css`, imported via `frontend/src/styles.css`.

## Elevation & Depth

- Subtle surface lift on cards via `--shadow: 0 1px 3px rgba(19, 29, 50, .05), 0 8px 24px rgba(19, 29, 50, .04)` paired with `1px solid var(--line)` borders.
- Modals use `0 25px 70px rgba(0, 0, 0, 0.35)` over a blurred backdrop.

## Shapes

- **Radii:** `8px` buttons/inputs, `10px` brand mark, `12px` cards/stat-cards, `16px` modals, `999px` status pills.

## Components

- **Buttons:** `.btn-primary`, `.btn-secondary`, `.btn-ghost`, `.btn-danger` (`min-height: 40px`).
- **Wizards:** `Auth.jsx` 2-step SignUp, `CreateChallenge.jsx` 3-tab Studio (`Specs` | `Test Cases` | `Rubric`), `SubscriptionModal.jsx` 3-step Academic License activation (Offline `.lic` / University PO).
- **Code Lab:** `CodeEditor.jsx` (CodeMirror 6) + `ConsoleTerminal.jsx` (Interactive Stdin/Stdout + Sample Tests + `compilerHints.js` banner).

## Do's and Don'ts

- **Do** keep all assets and fonts 100% offline-bundled (`public/dist/`).
- **Do** gate dev/demo credentials (`import.meta.env.DEV`) out of production bundles.
- **Don't** add `border-left` accent stripes on cards/nav items, top rainbow gradient bars on modals, or `background-clip: text` gradients on headings (`impeccable detect` must exit `0`).
- **Don't** reintroduce commercial SaaS credit-card/e-wallet forms into `SubscriptionModal.jsx`.
