---
name: lowchrome
description: Check any software UI for sloppy design with the lowchrome linter and fix what it finds, web or native. Use after creating or changing a page, screen, window, sidebar, panel, component or stylesheet (HTML, CSS, Tailwind, JSX/TSX, Vue, Svelte, Storybook), or a desktop, terminal or mobile app (gpui, Herdr mods, SwiftUI, Electron and others, from a screenshot), when the user says a UI looks sloppy, generic, cluttered, AI-made or off, or asks to deslop, lint or review a design. Not for backend code or a wording-only change.
---

# lowchrome

High signal, low chrome. The linter reads source, rendered pages and pictures of apps, and reports measurable faults: nested boxes,
leaked literals, competing buttons, near-miss alignment, flat hierarchy, too much chrome, false affordances, decoration,
raw code as labels, and text that does not fit.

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

## Fix

1. Before editing, decide for the screen: what is read first, what is the one main action, which groups need a box.
2. Fix causes. Flatten nesting and group with space and type. Put values in the project's tokens. Keep one filled button.
   Fix the shared parent's layout, not one child's offset.
3. Rerun the same command, then look at the rendered screen yourself at both sizes (for an app, take a new screenshot).

Never pass by using `--ignore`, editing the allow file, removing a class to dodge a rule, or hiding content. If a finding
is wrong for this design, leave it and tell the user why. Only the user decides to add a baseline.

A clean run means those faults are absent, not that the design is good. Compare the result with the user's reference
or picture, and ask for one when the look is theirs to decide.
