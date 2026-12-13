---
name: CodeRoom
description: Programming classes, challenges and grading that run on a school's own lab server
colors:
  ink: "#1b1d22"
  muted: "#686d78"
  line: "#e2e3e6"
  surface: "#ffffff"
  canvas: "#f6f6f7"
  brand: "#9b1c31"
  link: "#1f56b5"
  success: "#17734a"
  warning: "#8a5a00"
  danger: "#b3261e"
typography:
  body: { fontFamily: "IBM Plex Sans", fontSize: "15px", lineHeight: 1.5 }
  code: { fontFamily: "IBM Plex Mono" }
rounded: { control: "6px", panel: "8px", dialog: "10px" }
---

## Overview

CodeRoom is a tool people use for hours in a computer lab. Screens are quiet, dense enough to scan, and say what things are in plain words. Tokens live in `frontend/src/styles/app.css`; the coding workspace has its own light and dark palette in `workspace.css`.

## Colour

- Crimson (`--brand`) marks identity and where you are: the logo, the current menu item, the current tab. Never a button.
- Ink (`--ink`) is the main action. One primary button per view.
- Green, amber and red only mean pass, waiting and fail, and always come with a word.

## Type

IBM Plex Sans and Mono, bundled from npm (`@fontsource`), so nothing is fetched from the internet. Three weights: 400, 500, 600. Labels are sentence case.

## Layout

- App shell: sidebar with the person's classes, one content column up to 1180px.
- Classes and work are lists, not card grids. Tables are for comparing people.
- Coding workspace (`#/challenge/:id`) fills the window: statement on the left, editor over output on the right, both dividers draggable and keyboard operable.
- Below 900px the sidebar becomes a drawer and the workspace stacks.

## Rubrics

One rubric, shown the same way in four places: the builder, the workspace's Grading tab, the review panel and the result. Test criteria are filled in automatically; everything else starts empty until a person scores it.

## Don't

- Gradients, banners on class cards, icon tiles, uppercase eyebrow labels, rows of stat cards.
- Numbers, logs or statuses that are not real data.
- Settings that do nothing.
- Anything loaded from a CDN.

## Refinement rules

- Keep the staging visual language as the source of truth: crimson identity accent, ink primary actions, IBM Plex Sans/Mono, quiet neutral surfaces, and compact information-first layouts.
- Use subtle elevation to distinguish meaningful cards from the page canvas; avoid strong shadows on every nested region. Clickable cards must have visible hover and keyboard-focus states.
- Preserve existing page composition. Improve hierarchy with measured spacing, clearer heading rhythm, and consistent component states before introducing new card grids or decorative elements.
- The `main` branch's product-contract discipline is adopted through `PRODUCT.md`; its indigo/navy rebrand, marketing-heavy layouts, and older component implementations are not copied wholesale.
