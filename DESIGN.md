---
name: CodeRoom
description: Offline-first programming classrooms, assessment and grading for university labs
colors:
  primary: "#4F46E5"
  primaryDark: "#4038C9"
  primarySoft: "#EEEDFF"
  ink: "#18202F"
  muted: "#687183"
  line: "#E5E7ED"
  surface: "#FFFFFF"
  canvas: "#F6F7F9"
  sidebar: "#10172A"
  success: "#16805B"
  warning: "#A66108"
  danger: "#C43D4F"
typography:
  body: { fontFamily: "IBM Plex Sans", fontSize: "15px", lineHeight: 1.5 }
  code: { fontFamily: "IBM Plex Mono" }
rounded: { control: "6px", panel: "8px", dialog: "12px" }
---

# CodeRoom design system

## Product character

CodeRoom is an **academic code studio**: focused enough for long lab sessions, but distinctive enough to feel like a real product rather than a generic school dashboard. Deep ink anchors navigation and high-attention teaching surfaces; electric indigo marks momentum and interaction. Large classroom banners, code-derived details and layered surfaces establish identity without competing with the editor.

## Foundations

### Color

- Indigo is the brand and interaction color. It marks primary actions, links, focus, active tabs and selected navigation.
- The deep-ink sidebar anchors the product identity. Classroom banners and compact summary surfaces may also use deep ink to create hierarchy; content surfaces remain neutral and bright.
- Green, amber and red communicate only success, waiting/risk and failure. A word or icon always accompanies the color.
- Page backgrounds use a cool `#F3F4F9`; working surfaces use white. Persistent cards use a low-contrast ring and soft ambient shadow so they separate from the canvas without looking elevated like dialogs.

### Typography

- IBM Plex Sans and IBM Plex Mono are bundled from npm for offline use.
- The type scale is 12, 13, 14, 15, 17, 20, 24 and 30px.
- Page titles are 24px/600. Section titles are 17px/600. Body text is 15px/400.
- Code, class codes, changing numeric values and terminal output use the mono face or tabular numerals.
- Labels and actions use sentence case.

### Spacing and shape

- Spacing scale: 4, 8, 12, 16, 20, 24, 32 and 40px.
- Controls use an 8px radius, panels 12–14px and dialogs 12px. Classroom banners use 18px.
- Controls are at least 38px high on desktop and 44px on narrow/touch layouts.
- Shadows are strongest on floating menus and dialogs. Persistent feature cards may use a restrained layered shadow; dense tables and lists stay structurally flat.

## Application shell

- Desktop uses a 248px dark sidebar, a restrained top context bar and a content column up to 1280px.
- The sidebar contains only role-level navigation plus the user's active classes. Classroom-specific navigation lives inside the classroom.
- Student navigation: Classes, To-do, Archived classes, Settings.
- Professor navigation: Classes, Submissions, Archived classes, Settings.
- Administrator navigation: Overview, People, Schools, Settings.
- Below 900px the sidebar becomes a modal drawer. The top bar remains visible and provides the menu trigger and current context.
- Active navigation uses a filled indigo state, not only an edge marker. The product mark and active state are the strongest color moments in the shell.

## Classroom architecture

Every classroom uses the same mental model:

1. **Stream** — announcements and class updates.
2. **Classwork** — coding challenges and deadlines.
3. **People** — professor and roster information.
4. **Grades** — submission state, scores and feedback.

Professors also have **Live monitor**, because it is an active lab-management tool rather than course content.

The classroom header is a deep-ink banner containing class identity, supported actions and classroom tabs. It is the visual anchor that distinguishes a class workspace from a generic settings or administration page.

## Workflow priorities

- Student home: due next, missing work, classes, recently graded work.
- Professor home: submissions waiting for review, class activity summary, managed classes.
- Administrator: actionable people and school management before aggregate counts.
- Lists are preferred for work; classes use branded cards because they are destinations and benefit from stronger recognition. Tables are used when users need to compare records.

## Coding workspace

- The workspace fills the viewport and protects editor space.
- Desktop: statement panel on the left; editor above terminal/test output on the right. Both dividers remain keyboard operable.
- Tablet: statement, editor and output stack without hiding controls.
- Mobile: controls wrap, tabs scroll, and output/test details become one-column.
- Run is secondary; Submit is the single primary action. Save, deadline and execution state remain visible without competing with the code.

## Components and states

- Primary buttons are indigo, secondary buttons are white with a neutral border, and destructive buttons are red. On deep-ink banners, the primary action inverts to white.
- Focus uses a visible 2px indigo ring.
- Tabs use an indigo underline and do not rely on color alone; active state is also conveyed by placement and weight.
- Empty states explain the surface and offer one supported next action where one exists.
- Loading, error, success, disabled and empty states use the same spacing and type system as loaded content.
- Dialogs close with Escape, use explicit action labels and keep destructive actions visually distinct.

## Accessibility and motion

- Target WCAG 2.2 AA contrast and keyboard completion for every workflow.
- Native controls are preferred. Icon-only actions require accessible names.
- Motion is limited to short, interruptible state transitions. `prefers-reduced-motion` removes nonessential movement.
- Input text is at least 16px on narrow screens to prevent mobile browser zoom.

## Do not

- Add unsupported settings, analytics, notifications or assignment types.
- Use glassmorphism, rainbow status cards, icon tiles or decorative charts.
- Add decoration that does not reinforce the code-studio identity or content hierarchy.
- Load fonts, icons or images from a CDN.
- trade editor space for decorative product chrome.
