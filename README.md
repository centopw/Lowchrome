# lowchrome

High signal, low chrome. Use a small set of design tokens and give the most important content and action the clearest hierarchy. Lowchrome checks source and rendered pages for eight signs that the interface is getting in the way.

## Install

Lowchrome is private and unpublished. With Node.js 20 or later, run these commands in the checkout.

```sh
npm install
npm pack
```

Copy `lowchrome-0.1.0.tgz` into the target project and install it there.

```sh
npm install -D ./lowchrome-0.1.0.tgz
```

Rendering requires Google Chrome or Playwright's Chromium. Lowchrome tries Chrome first. To install Chromium, run `npx playwright-core install chromium`.

## Run

```sh
npx lowchrome src
npx lowchrome src --url http://localhost:3000/dashboard --url ./settings.html
npx lowchrome src --storybook http://localhost:6006 --viewport 1440x900 --viewport 390x844
```

| Argument | What it does |
| --- | --- |
| `[dir]` | Scan a source directory, defaulting to `.`. In Git, read tracked files and unignored untracked files. Otherwise, skip `node_modules`, `dist`, `build`, and dot directories. |
| `--url <url\|file>` | Render an HTTP(S) URL, file URL, or local HTML path. Repeat for more pages. |
| `--storybook <url>` | Render each story listed in the Storybook's `index.json`. |
| `--viewport WxH` | Set a viewport in CSS pixels. Repeat for more sizes. The defaults are `1440x900` and `390x844`. |
| `--allow <path>` | Apply a checked-in baseline such as `.lowchrome.allow`. |
| `--update-allow <path>` | Write the current findings as a baseline. |
| `--ignore <lint,...>` | Skip a comma-separated list of lints for this run. |
| `--write-ir <path>` | Save the source and rendered facts as JSON Lines. |
| `--from-ir <path>` | Lint existing JSON Lines. Use it on its own as the input, without a directory, URL, Storybook, viewport, or `--write-ir`. |
| `--annotate <out.png>` | Reopen screen URLs and draw findings on PNG screenshots. Several screens get numbered filenames such as `out-1.png`. |
| `--json` | Write a JSON object with diagnostics, viewport count, and fixed baseline entries. |
| `-V`, `--version` | Print the version. |
| `-h`, `--help` | Print usage. |

With no URLs or Storybook, a run scans source only. Exit status is `0` for a clean run, `1` for findings, or `2` for invalid input or failed reads, including HTTP errors.

## Dashboard examples

[Sloppy](examples/sloppy.html) and [improved](examples/improved.html) show the same shipment data and actions. The redesign removes nested boxes, aligns the sections, and makes export the primary action. From the checkout, run both at the default sizes.

```sh
node bin/lowchrome.js examples --url examples/sloppy.html
node bin/lowchrome.js examples --url examples/improved.html
```

The sloppy run reports 20 findings covering all eight lints. This is its desktop `cta-fight` diagnostic.

```text
error[cta-fight]: 2 primary-emphasis buttons compete in one viewport
  --> sloppy.html (1440x900) <a class="action primary"> ("Export CSV")
  --> sloppy.html (1440x900) <a class="action secondary"> ("Shipment log")
  = note: sloppy.html (1440x900)
  = help: What is the one thing to do on this screen? Keep that filled; make the others outline, ghost or links.
```

The improved run reports `lowchrome: 0 errors across 2 viewports`.

## A clean run

Lowchrome looks for specific sloppy patterns. Whether a design is good, feels current, and serves its users takes a look at the rendered screen. A plain draft can pass every lint and still be too basic for its users. Give your agent a visual target, such as a screenshot or mockup, alongside the linter. Compare the rendered result with that target.

## Lints

| Lint | What it catches | Decision |
| --- | --- | --- |
| `card-ception` | More than two nested surfaces | Which group needs a box? |
| `token-leak` | Literals that bypass tokens, or too many radii, shadows, or font sizes | Which design token should everyone use? |
| `cta-fight` | Several high-emphasis actions within one viewport height | Which action should come first? |
| `alignment-drift` | Siblings that almost share an edge or center line | Which parent should set this alignment? |
| `hierarchy-flat` | Similar heading and body sizes, or too much bold text | What should people read first, second, and third? |
| `chrome-bloat` | Bars and surfaces that claim over 55% of the first desktop viewport | What deserves that space? |
| `affordance-lie` | Elements that look clickable and small mobile tap targets | Does this act, and can someone tap it? |
| `decor-slop` | In-flow blur, vivid gradients behind text, or emoji that open headings, list items, or buttons | What information does this decoration carry? |

## Allow file

Use a baseline to track existing debt across runs with the same inputs.

```sh
npx lowchrome src --url http://localhost:3000/dashboard --update-allow .lowchrome.allow
npx lowchrome src --url http://localhost:3000/dashboard --allow .lowchrome.allow
```

The file contains sorted `<lint> <key>` lines. Counting lints append ` #<count>`. A count at or below the baseline passes. New keys and higher counts fail. Fixed entries for inputs checked in the run are reported without failing it.

## Bring your own frontend

For a renderer outside the browser frontend, write version 0 JSON Lines. Start with a header, give each screen an ID and size, and report nodes in CSS pixels relative to the page. Include the observed text, styles, and interactions your renderer can supply. See [the IR contract](docs/DESIGN.md#4-the-ir-version-0) for all fields.

```jsonl
{"version":0,"producer":"my-renderer"}
{"screen":{"id":"dispatch@390x844","name":"/dispatch","width":390,"height":844}}
{"node":{"screen":"dispatch@390x844","id":1,"tag":"body","box":[0,0,390,844]}}
```

Save this as `screen.jsonl` and run `npx lowchrome --from-ir screen.jsonl`. Replaying IR requires no browser unless you also annotate URL-backed screens.

## Use as a skill

[The skill](skills/lowchrome/SKILL.md) tells an agent when to run lowchrome and how to fix what it finds. From the checkout, link it into your agent's skills folder. Link it rather than copying it, because the skill finds the linter through that link.

```sh
ln -s "$PWD/skills/lowchrome" ~/.claude/skills/lowchrome
```

## Paste into AGENTS.md

```md
Run lowchrome on the affected screens at mobile and desktop sizes.
Fix findings from first principles. Decide what users need to see and do first,
which groups need boundaries, and which spacing, type, and color tokens express that hierarchy.
Check the rendered result and rerun lowchrome. Do not silence findings with
--ignore, allow-file edits, or class shuffling just to pass.
```

## Known limits

- The browser frontend has no login flow. Capture authenticated screens with your own producer and pass the IR to `--from-ir`.
- The IR records contrast where it can compute it. The lints cover neither contrast compliance nor component prop surfaces.
- Svelte and Vue templates use the HTML grammar. An expression like `a<b && c>d` can look like a tag, and a dynamic class can leave a misleading literal match in the source index. Check the rendered element if a source line looks wrong.
- Tailwind bracket checks look for literal colors and lengths. Shorthand with a literal fallback such as `bg-[--brand,#f00]` can still be flagged.
- An empty Storybook is an error. An IR replay can only report fixed source entries for files represented by style records.

The design was inspired by deslop-please. The projects share no code. [deslop-please](https://github.com/deterministic-machines/deslop-please)

## License

[MIT](LICENSE)
