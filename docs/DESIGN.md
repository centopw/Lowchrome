# lowchrome: design

A linter for sloppy UI. One idea: **high signal, low chrome. Strict tokens, clear hierarchy.**

This file is the contract between the parts. If code and contract disagree, change the contract on purpose, not by accident.

## 1. What we learned from deslop-please

Studied: `deterministic-machines/deslop-please` 0.3.0 (commit a2945f2), a Rust linter for code structure. We share ideas, not code.

**What it is.** Tree-sitter frontends lower each language to an IR (JSON Lines). Seven lints read only the IR. Output is rustc-style text, JSON or SARIF. Exit 0 is clean, 1 is findings, 2 is a usage or read error.
**How agents use it.** A CLI and a few lines for `AGENTS.md` that ask questions ("why do we have these fields at all?") and forbid mechanical fixes. There is no plugin or server.
**What it catches.** module-cycle, tangle, field-leak, shallow-module, wide-directory, long-file, time-in-test.
**What it misses, by design.** Anything only visible after rendering: layout, colour, type, hierarchy, affordance.

| Idea | Verdict | Reason |
|---|---|---|
| One philosophy; each lint is a consequence of it | adopt | An agent can reason from one idea to a fix that no rule lists |
| IR between frontends and lints | adopt | Lints stay pure and testable; other tools can produce the IR |
| "Facts, not answers" and "never guess, never drop" | adopt | A wrong source line sends an agent to edit the wrong file; a missing one only says less |
| rustc-style diagnostics, stable keys, allow file, exit codes | adopt | Agents and CI already read this shape |
| Every threshold is a named constant with its reason | adopt | Thresholds without a reason are the "200 arbitrary rules" we want to avoid |
| AGENTS.md text that asks for first-principles fixes | adopt | Without it, agents silence the linter |
| Tree-sitter as the only frontend | change | CSS resolves only when rendered, so a browser frontend carries most lints |
| Remedies live only in the README | change | Each diagnostic carries `help`, because an agent may see only the output |
| Pictures drawn under the text | change | For UI the picture is the page itself: `--annotate` boxes the offenders on a screenshot |
| Shrunk debt stays allowed (cycles) | change | Our counting lints allow a count at or below the baselined one |
| Rust | change | The browser driver and the audience are both on npm |
| SARIF | drop for now | Not asked for; `--json` covers agents. Add it when a CI needs it |
| wide-directory, long-file | drop | File layout is not UI |

## 2. Decisions and assumptions

- **Name** `lowchrome`: package, binary and `.lowchrome.allow`.
- Plain ESM JavaScript, Node >= 20, no build step. `node:test` for tests. No new dependencies beyond package.json.
- Published on npm as `lowchrome`. MIT licence.
- `playwright-core` drives installed Chrome first, then Playwright's own Chromium. We never download a browser.
- More than 4 radii on one screen is a finding.
- Component prop surfaces are left out: that is component API design, not something a rendered page shows.
- Contrast ratio is recorded in the IR. No lint reads it yet.
- Svelte is read with the HTML grammar, since no maintained Svelte grammar ships WASM on npm. Vue templates likewise.
- Native apps are read from a picture, because many expose no element tree. macOS's Vision reads the text through `osascript`: nothing to install and nothing leaves the machine. Other systems get a clear error.
- A picture yields text lines only. Picture rules ask for more evidence than the rendered ones, and every finding says it is an estimate. We do not guess boxes, buttons or colours from pixels.
- No server (MCP): agents already run the command through the skill.
- Open: pages behind a login. Today: a producer writes the IR and `--from-ir` lints it.

## 3. Files

```
bin/lowchrome.js        entry: calls main(argv), sets exit code
src/cli.js              parseArgs (node:util), orchestration
src/format.js           text and JSON rendering
src/allow.js            allow file
src/ir.js               parse, serialise, validate the IR
src/color.js            CSS colour parsing, luminance, contrast, hue
src/lint/index.js       LINTS, check(ir)
src/lint/<name>.js      one file per lint
src/lint/picture.js     the rules that read pictures
src/static/*.js         source frontend; native.js reads gpui chains
src/picture/*.js        picture frontend; read-text.js runs in osascript
src/runtime/*.js        browser frontend, source mapping, annotate
test/*.test.js          tests; fixtures in test/fixtures/
```

## 4. The IR (version 0)

JSON Lines. First the header, then records in any order. Absent means unknown or none; producers omit empty fields. Readers ignore unknown fields and unknown record kinds. Validation rejects: wrong version, missing required fields, duplicate node ids in a screen, unknown `screen` or `parent`, non-finite boxes.

```json
{"version":0,"producer":"lowchrome"}
{"style":{"file":"src/Card.tsx","line":18,"column":5,"form":"arbitrary","value":"p-[13px]"}}
{"motion":{"file":"src/sidebar.css","line":7,"column":3,"selector":".sidebar .nav-active::before","value":"nav-active"}}
{"screen":{"id":"/dashboard@1440x900","name":"/dashboard","url":"http://localhost:3000/dashboard","width":1440,"height":900}}
{"node":{"screen":"/dashboard@1440x900","id":7,"parent":3,"tag":"div","box":[16,80,540,140]}}
```

**style**: a literal written in source. `form` is `raw-color` (hex/rgb/hsl/oklch etc. literal), `arbitrary` (Tailwind bracket value) or `inline` (literal px or colour in a style attribute/object). `property` when known.

**motion**: a `view-transition-name` declaration: `{file,line,column,selector,value}`, all required. `selector` is the rule's selector list as written, or the generated box (`::before`/`::after`) when a Tailwind `before:`/`after:` utility carries the name. `value` is the declared name, `none` included, so the record is a fact and the lint decides.

**native**: a fact from native UI source: `{file,line,column,property,value}`, all required, `value` a string. `property` is `toolkit` (one per native file, so a run knows it met a native app), `text_size`, `rounded` (numbers), or `wrapping-text` (text of unknown length that may wrap inside a box of fixed height). Literal colours are `style` records.

**screen**: required `id`, `name`, `width`, `height`; optional `url`, or `picture` (the image's absolute path). On a picture screen sizes are in points and each node is one line of text: `tag` `text`, `text`, `name`, `box`, no parent. Only picture rules read it. `name` is the URL's path plus query (the file name for `file:` URLs), so keys survive a port change. A viewport under 768 wide is mobile; 1024 and up is desktop.

**node**: one per rendered element, in document order, parents first. Required: `screen`, `id` (integer), `tag`, `box` `[x,y,w,h]` in CSS px relative to the page, not the viewport. Optional:

| Field | Meaning |
|---|---|
| `parent` | id of the nearest emitted ancestor |
| `class` | the class attribute as written |
| `role` | explicit or implicit ARIA role: `button`, `link`, `textbox`, `checkbox`, `radio`, `switch`, `tab`, `combobox`, `slider`, `heading`, `listitem`, `navigation`, `banner`, `contentinfo`, `complementary`, `main`, `dialog`, `img`... |
| `name` | visible label of an interactive node or heading, whitespace collapsed, at most 80 characters |
| `text` | the element's **own** text (direct text nodes only), collapsed, untruncated |
| `textBox` | union box of that own text, from a Range |
| `interactive` | the element itself can be operated: native control, link with href, interactive role, or `tabindex >= 0` |
| `disabled`, `modal`, `selected` | `selected` covers aria-selected, aria-pressed, aria-current, aria-checked |
| `label` | is a `<label>` or inside one |
| `hover` | a stylesheet has a `:hover` rule whose subject is this element |
| `font` | `{family,size,weight,lineHeight}`; numbers in px, on nodes with own text |
| `color`, `background` | computed colours; `background` omitted when fully transparent |
| `backgroundImage` | computed value, when not `none` |
| `backgroundClip` | when it is `text` |
| `border` | `[top,right,bottom,left]` widths; a side counts 0 when its style is none or its colour is transparent; omitted when all 0 |
| `radius` | largest corner in px; omitted at 0 |
| `shadow`, `backdropFilter` | computed value, when not `none` (drop fully transparent shadow layers) |
| `padding` | `[t,r,b,l]`, omitted when all 0 |
| `display`, `position`, `cursor` | computed; omit `static` and `auto` |
| `alignItems` | on flex and grid containers |
| `contrast` | own text colour against its effective backdrop, 2 decimals; omitted when the backdrop is an image or gradient |
| `source` | `{file,line,column}`, only when certain |

Not emitted: `display:none`, `visibility:hidden`, opacity 0, zero-area leaves, `script/style/head/template`, the inside of `svg`, and visually hidden (1px clipped) nodes. Descendants of a skipped wrapper attach to the nearest emitted ancestor. `body` is emitted and is the root.

**Facts, not answers.** The IR never says "this is a card" or "this is a primary button". Lints conclude that.

## 5. Interfaces

```js
// src/ir.js     ir = {version, producer, styles: [], screens: [], nodes: []}
parseIr(text) -> ir            // throws Error("line N: why")
serializeIr(ir) -> text
// src/color.js  (runtime injects its own in-page code where it must)
parseColor(css) -> {r,g,b,a} | null      // hex, rgb(), hsl(), oklch(), oklab(), color(srgb ...), named
over(top, bottom), contrast(a, b), toHsl(c)
// src/lint/index.js
LINTS                          // names, in the order of section 6
unchecked(ir) -> string[]      // what the run could not see
check(ir) -> Diagnostic[]      // pure, sorted by lint order then key
// src/static/index.js
readSource(root) -> Promise<{styles, motions, elements}>
   // elements: {file,line,column,tag,class?,text?}: literal class and text only; not part of the IR
// src/runtime/index.js
readScreens({urls, viewports:[{width,height}], elements}) -> Promise<{screens, nodes}>
storybookUrls(base) -> Promise<string[]>        // from <base>/index.json, type "story" only
annotate({ir, diagnostics, path}) -> Promise<string[]>   // files written
// src/picture/index.js
readPictures({paths, scale, area}) -> Promise<{screens, nodes}>
// src/allow.js
parseAllow(text), serializeAllow(diagnostics), applyAllow(diagnostics, allow) -> {remaining, fixed}
// src/format.js
renderText(diagnostics, {viewports, fixed, allowPath, color}), renderJson(...)
```

```js
Diagnostic = {
  lint, key, message,
  count,                 // optional: set by counting lints, used by the allow file
  locations: [{file,line,column,label?} | {screen,label?}],   // at least one
  notes: [string], help: string,
  nodes: [{screen, id}], // what --annotate draws
}
```

`key` is stable across runs, ports, and content or geometry changes: screen name + `mobile|tablet|desktop` + a structural signature (tag and class path). It never holds line numbers or coordinates. Findings with the same key merge. Lists in notes stop at 7, then `and N more`.

## 6. What sloppy means

Lints are deterministic and read only the IR. Every threshold is an exported, commented constant.

Shared notions (`src/lint/`, one helper file):
- **Surface**: a non-interactive node with element children that draws a box: a border on all four sides, or a shadow, or a background that differs from the backdrop behind it. Not surfaces: the root node (`body`), the page canvas (covers >= 90% of the viewport in both directions, no border or shadow), and an icon tile (a small box holding only an image or svg, no text).
- **Active layer**: when a `modal` dialog is present, viewport lints look only inside the last one.

| Lint | Reports when | Must not report |
|---|---|---|
| `card-ception` | a chain of more than 2 nested surfaces. One finding per deepest chain, notes list each depth with tag, class and size | pills and badges (no element children), buttons, inputs |
| `token-leak` | (source) literals of any `form`, grouped per file; (screen) more than 4 radii, 3 shadows or 5 font sizes. A radius >= half the shorter side counts as the single value `full` | custom property definitions, values that go through `var()` or `theme()` |
| `cta-fight` | more than 1 high-emphasis button within one viewport height of page. High emphasis: enabled button, or link drawn as one (padding + background), with an opaque fill that is saturated or has contrast >= 3 with its backdrop | `selected` nodes, tabs, switches, checkboxes, radios |
| `alignment-drift` | siblings stacked in a column or placed in a row that share no edge or centre line (within 0.5px) and whose nearest edges differ by 1 to 5px. When both siblings are unsurfaced their boxes are invisible, so compare the edges of their content (box less border and padding) instead of their boxes | inline nodes, absolute or fixed nodes, rows with `alignItems: baseline`, table internals, and 1px of content drift when the outer boxes are flush and both centres agree: that is one sibling's own border or padding, not a nudge |
| `hierarchy-flat` | largest heading (or largest text if no heading) / body size < 1.25, body being the size with most characters; or > 40% of visible characters at weight >= 600. Needs >= 80 characters on screen | short screens |
| `chrome-bloat` | desktop only, first viewport: over 55% of it is chrome. Rasterise in 8px cells: chrome is any cell in a navigation, banner, complementary or contentinfo landmark, or in a surface and not covered by content. Content is text boxes, images, svg, canvas, video and controls outside those landmarks | plain whitespace: it is how we want groups separated |
| `affordance-lie` | non-interactive topmost node with `cursor: pointer`, or `hover` on a node with a fill or border, and no interactive ancestor or descendant and not a label; on mobile, interactive targets under 44x44 (one finding per screen) | links inside a run of text, disabled controls, controls whose label is large enough |
| `decor-slop` | `backdropFilter` blur on a node that is not fixed, sticky or a dialog; a gradient with two saturated stops at least 30 degrees of hue apart on a node holding text; an emoji opening a heading, list item or button | gradients on images or empty decoration; plain digits, `#`, `*`, (c), (r), (tm) |
| `text-contrast` | a text node whose recorded `contrast` is under 4.5:1, or under 3:1 for large text (>= 24px, or >= 18.66px at weight >= 700). One finding per floor and screen, with the worst 7 listed | disabled controls, gradient text (`backgroundClip: text`), and text whose backdrop is an image or gradient, which the capture leaves unmeasured |
| `transition-cover` | (source) a `view-transition-name` whose selector targets a `::before` or `::after` box, as CSS or a `before:`/`after:` utility, and whose value is not `none`, `auto` or `match-element`. During a view transition the named box paints as its own layer above the root snapshot and covers the text it belongs to | names on the element that holds the text, and the `::view-transition-*` pseudo-elements |
| `raw-text` | (picture) lines with a shell command, absolute path, language tag or Markdown marks; 3 or more neighbours with the same text of 12 characters or more | short repeated states such as "In progress"; `~` paths; text outside `--area` |
| `text-fit` | (picture) two lines whose boxes overlap by 20% or more; (gpui source) a template or a name-like value in a box of fixed height that neither truncates, scrolls nor keeps its own width | text whose length is known from the source |

On a picture `alignment-drift` reports a single line 2 to 5 points off a left edge that at least 3 neighbours share. The lower bound grows with the window (3.2 points at 1470), because recognition rounds positions. In gpui source `token-leak` also counts distinct text sizes (max 5) and corner sizes (max 4) across the app.

`help` asks for the decision, not the edit. For each lint:

- card-ception: "Which one of these groups needs a box? Keep that one, flatten the rest, and separate them with spacing, alignment and type."
- token-leak: "Which token should this be? Move it to the design system's scale once, then use the token everywhere, not only here."
- cta-fight: "What is the one thing to do on this screen? Keep that filled; make the others outline, ghost or links."
- alignment-drift: "Which parent owns this edge? Fix its grid, gap or padding; do not nudge the child."
- hierarchy-flat: "What should be read first, second, third? Give each level its own size and save bold for what must stand out."
- chrome-bloat: "What did the user come here to see? Give it the space: cut or merge bars, panels and padding."
- affordance-lie: "Does it act? Then make it a real button or link, big enough to tap. If not, stop it looking like one."
- decor-slop: "What does this decoration tell the user? If nothing, remove it; if something, say it with words, an icon or a token."
- text-contrast: "Is this text meant to be read? If yes, raise the colour to the floor or make the text larger and bolder; if not, remove it."
- transition-cover: "Name the element that holds the text, then hide the old copy with ::view-transition-old(name) { display: none; }."
- raw-text: "What does the reader need to know here? Say that in plain words; keep commands, paths and marks for a detail view."
- text-fit: "What happens to the longest text? Let the row grow, or keep the text on one line and cut it with an ellipsis."

## 7. CLI

```
lowchrome [dir] [--url <url|file>]... [--storybook <url>] [--viewport WxH]...
          [--image <window.png>]... [--image-scale <n>] [--area X,Y,W,H]
          [--allow <path>] [--update-allow <path>] [--ignore <lint,...>]
          [--write-ir <path> | --from-ir <path>] [--annotate <out.png>]
          [--json] [-V] [-h]
```

- `dir` (default `.`) is scanned as source; files come from `git ls-files -co --exclude-standard`, else a walk that skips node_modules, dist, build and dot directories. Without `--url` only source lints run, and the summary says so.
- Viewports default to `1440x900` and `390x844`. `--url` accepts a path to an HTML file.
- Unknown options, lints or viewports, a page that fails to load, and an HTTP status >= 400 are exit 2 with a one-line reason. A page that did not load is never "ok". Neither is a picture without readable text.
- Exit 3: native source without findings and without a picture. The app was not looked at, so it has not passed.
- The summary lists what was not checked; `--json` has it as `unchecked`.
- Allow file: `<lint> <key>` lines, sorted, plus ` #<count>` for counting lints. More than the baselined count is a new error; fixed entries never fail.

```
error[cta-fight]: 3 primary-emphasis buttons compete in one viewport
  --> src/Header.tsx:42:9 ("Upgrade now")
  --> src/Toolbar.tsx:19:5 ("Create report")
  = note: /dashboard at 1440x900
  = help: What is the one thing to do on this screen? ...

lowchrome: 14 errors across 2 viewports
```

Node without a source: `--> /dashboard (1440x900) <div class="...">`. Colour only on a TTY and without `NO_COLOR`.

## 8. Source mapping

In order, first certain answer wins: a `data-source="file:line:col"` attribute; Svelte's `__svelte_meta.loc`; React's `_debugSource` on the fiber; then the static `elements` index, by tag and exact class, narrowed by text. Two candidates left means no `source`. Paths are relative to the scanned directory; a framework path outside it is dropped.
