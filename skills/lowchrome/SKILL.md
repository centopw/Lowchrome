---
name: lowchrome
description: Check any software UI for sloppy design with the lowchrome linter and fix what it finds, web or native, static or moving. Use after creating or changing a page, screen, window, sidebar, panel, component or stylesheet (HTML, CSS, Tailwind, JSX/TSX, Vue, Svelte, Storybook), or a desktop, terminal or mobile app (gpui, Herdr mods, SwiftUI, Electron and others, from a screenshot), when the user says a UI looks sloppy, generic, cluttered, AI-made or off, when a transition, animation or moving highlight looks wrong, or asks to deslop, lint or review a design, design the motion, or show design options to choose from. Not for backend code or a wording-only change.
---

# lowchrome

High signal, low chrome. The linter reads source, rendered pages and pictures of apps, and reports measurable faults: nested boxes,
leaked literals, competing buttons, near-miss alignment, flat hierarchy, too much chrome, false affordances, decoration,
a moving highlight that covers its own label, text too quiet to read, raw code as labels, and text that does not fit.

## Choose the input

| UI | Pass |
| --- | --- |
| Web page, Storybook, HTML file, Electron page you can serve | `--url` or `--storybook` |
| Desktop, terminal or mobile app | `--image` with a screenshot of the window |

## Run on the web

```sh
npx --yes lowchrome src --url http://localhost:3000/the-page
```

This uses the project's own copy if it has one, and otherwise fetches it from npm. It needs Node.js 20 or later and Google Chrome;
without Chrome, run `npx playwright-core install chromium` once.

- Always pass `--url` for each affected screen: a URL or an HTML file, repeatable. Without it only source is checked, and
  most faults show only when rendered. For Storybook use `--storybook http://localhost:6006`.
- The first argument is a folder, not a file. Default sizes are 1440x900 and 390x844.
- `--annotate <scratch path>.png` draws the findings on screenshots. Look at them.
- Exit 0 is clean, 1 means findings, 2 means the run itself failed. 2 is never a pass.
- Pages behind a login cannot be rendered by it. Say so; do not report them as checked.
- If the project has `.lowchrome.allow`, pass `--allow .lowchrome.allow`.

## Run on a native app

```sh
npx --yes lowchrome src --image window.png --image-scale 2 --annotate marked.png
```

- Take the screenshot without touching the user's pointer or keyboard. Use the app's own command if it has one
  (`herdr-app shot window.png`), a simulator's (`xcrun simctl io booted screenshot window.png`), or ask the user for one.
- `--image-scale 2` for Retina screenshots. `--image` needs macOS; elsewhere, say the picture was not linted and review it by eye.
- If the window holds a terminal, editor or log, pass `--area X,Y,W,H` in picture pixels around the interface you changed.
- `src` finds gpui JavaScript by its imports. Other native source is not read.
- Picture findings are estimates. Confirm each one in the picture before you change code.
- Exit 3 means source only: nobody looked at the app. It is not a pass; take a screenshot.
- Then look at the picture yourself for what the output lists as not checked: nested boxes, competing buttons, colours,
  click targets, text squashed together, and menu entries centred where a list should be left-aligned. Take a second
  picture with long names and a narrow window.

## Motion

Motion answers a question the user already has: where did this come from, what changed, is it the same thing that moved.
Motion that answers nothing is chrome. Captures run with animation and transition off, so the resting state is all the
linter sees: motion is yours to design and to check.

Use the project's motion tokens. When it has none, add them before animating, and keep the app inside them:

| What moves | Setting |
| --- | --- |
| Hover, focus, press, toggle feedback | 120-160ms, `cubic-bezier(0.2, 0, 0, 1)` |
| Element entering | 200-300ms, `cubic-bezier(0.2, 0, 0, 1)` |
| Element leaving | 150-250ms, `cubic-bezier(0.4, 0, 1, 1)` |
| A thing moving between two places on screen | 250-350ms, `cubic-bezier(0.2, 0.8, 0.2, 1)` |
| The whole app | at most 3 durations and 2 easings, nothing above 400ms |

- Animate `transform` and `opacity`. Width, height, top, left, margin, padding and background-position are layout: move the
  thing with `transform` or a view transition instead of animating them.
- Start where the thing was and end where it is. No motion from off-screen, from `scale(0)`, or into nothing.
- Keep the result visible under `prefers-reduced-motion: reduce`: a cross-fade or an instant change, never nothing and
  never hidden content. Captures use that mode, so a reduce rule that hides a label reads as a missing label.
- A highlight that follows a selection moves in the same layer as its label:
  `.sidebar .row.current { view-transition-name: nav-active; }`, not `.sidebar .row.current::before`. A name on a generated
  box paints that box above the text, because the text stays behind in the root snapshot. Hide the old copy too, or the
  cross-fade prints the label twice: `::view-transition-old(nav-active) { display: none; }` and
  `::view-transition-new(nav-active) { animation: none; }`.
- Looping motion only for progress or waiting, and it stops when the wait does.

Check it yourself: click the item with motion on, freeze it part-way and at the end (`document.getAnimations()`, then
`pause()` each one), and look at both frames. Is every label and icon visible? Is no text printed twice? Does the movement
start and end on the element, not next to it? Check each layout the component has: sidebar, collapsed, phone.

## Preview

Capture one way for the whole pass, so a difference between shots is the design and not the capture:

- One scratch folder, files named `<screen>-<viewport>-<state>.png`, deleted when the pass ends.
- The same viewports every time (`--viewport 1440x900 --viewport 390x844` unless the user names others), same device scale.
- The same data, scroll position, open menus and focus in every shot. Never compare a hover state with a resting one.
- Stills with motion off. Motion frames with motion on, frozen at the same points for every option: start, part-way, end.
- One server on one port for the pass, stopped when you are done. Do not scatter previews across ports, folders or sizes.
- Show the result at both viewports, not only the one you changed, so the user sees what you saw.

## Options

When the user gave no visual target and did not ask for options, ask once before restyling whether they would like a few
options to choose from. Ask it as one numbered question, not a paragraph:

> This screen has a few directions. Want 2-3 options side by side before I change anything? 1. Yes, show the options.
> 2. No, go with your recommendation.

- Offer 2-3 options, each named by the decision it changes: "one filled action", "quieter secondary rows", "denser tags".
  Not a mood word on its own.
- Render every option on the same screens, viewports and states, captured the same way, and show them side by side.
- Run the same lint command on each option, and offer only options that pass.
- Do not restyle the project until the user picks; keep the options in scratch files or on a branch.

## Fix

1. Before editing, decide for the screen: what is read first, what is the one main action, which groups need a box, how
   the one thing that moves should move.
2. Fix causes. Flatten nesting and group with space and type. Put values in the project's tokens, motion included. Keep one
   filled button. Fix the shared parent's layout, not one child's offset.
3. Rerun the same command, then look at the rendered screen yourself at both sizes (for an app, take a new screenshot).
   If the change moves, click it with motion on and look at it mid-move as well.

Never pass by using `--ignore`, editing the allow file, removing a class to dodge a rule, or hiding content. If a finding
is wrong for this design, leave it and tell the user why. Only the user decides to add a baseline.

A clean run means those faults are absent, not that the design is good. Compare the result with the user's reference
or picture, ask for one when the look is theirs to decide, and offer the options above when they have none.
