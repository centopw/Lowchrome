---
name: lowchrome
description: Check a web UI for sloppy design with the lowchrome linter and fix what it finds. Use after creating or changing any page, screen, component or stylesheet (HTML, CSS, Tailwind, JSX/TSX, Vue, Svelte, Storybook), when the user says a UI looks sloppy, generic, cluttered, AI-made or off, or asks to deslop, lint or review a design. Not for backend code or a wording-only change.
---

# lowchrome

High signal, low chrome. The linter reads source and rendered pages and reports eight measurable faults: nested boxes,
leaked literals, competing buttons, near-miss alignment, flat hierarchy, too much chrome, false affordances, decoration.

## Run

Use the project's own copy when `npx --no-install lowchrome --version` works. Otherwise run the copy this skill belongs to, with this skill's folder in place of `SKILL_DIR`:

```sh
node "$(realpath SKILL_DIR)/../../bin/lowchrome.js" src --url http://localhost:3000/the-page
```

- Always pass `--url` for each affected screen: a URL or an HTML file, repeatable. Without it only source is checked, and
  most faults show only when rendered. For Storybook use `--storybook http://localhost:6006`.
- The first argument is a folder, not a file. Default sizes are 1440x900 and 390x844.
- `--annotate <scratch path>.png` draws the findings on screenshots. Look at them.
- Exit 0 is clean, 1 means findings, 2 means the run itself failed. 2 is never a pass.
- Pages behind a login cannot be rendered by it. Say so; do not report them as checked.
- If the project has `.lowchrome.allow`, pass `--allow .lowchrome.allow`.

## Fix

1. Before editing, decide for the screen: what is read first, what is the one main action, which groups need a box.
2. Fix causes. Flatten nesting and group with space and type. Put values in the project's tokens. Keep one filled button.
   Fix the shared parent's layout, not one child's offset.
3. Rerun the same command, then look at the rendered screen yourself at both sizes.

Never pass by using `--ignore`, editing the allow file, removing a class to dodge a rule, or hiding content. If a finding
is wrong for this design, leave it and tell the user why. Only the user decides to add a baseline.

A clean run means those faults are absent, not that the design is good. Compare the result with the user's reference
or picture, and ask for one when the look is theirs to decide.
