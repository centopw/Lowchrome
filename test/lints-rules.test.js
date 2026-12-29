import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check, LINTS } from '../src/lint/index.js';

function scene(elements = [], {
  id = 'page@1200x800', name = '/dashboard?tab=one', url = 'http://localhost:3000/dashboard?tab=one',
  width = 1200, height = 800, styles = [],
} = {}) {
  return {
    version: 0, producer: 'test', styles,
    screens: [{ id, name, url, width, height }],
    nodes: [
      { screen: id, id: 0, tag: 'body', box: [0, 0, width, height], background: 'white' },
      ...elements.map((element, index) => ({
        screen: id, id: index + 1, parent: 0, tag: 'div', box: [20, 20, 100, 60], ...element,
      })),
    ],
  };
}

const findings = (lint, elements, options) => check(scene(elements, options)).filter(entry => entry.lint === lint);
const border = [1, 1, 1, 1];
const branch = [
  { class: 'panel', border },
  { class: 'section', parent: 1, shadow: '0px 1px 4px black' },
  { class: 'group', parent: 2, background: '#ddd' },
  { tag: 'p', parent: 3 },
];

test('card-ception reports the deepest surface chains, including through unboxed wrappers', () => {
  const chain = [
    ...branch,
    { class: 'deep', parent: 4, border },
    { parent: 5 },
    { class: 'other', parent: 2, border },
    { parent: 7 },
  ];
  const result = findings('card-ception', chain);
  assert.deepEqual(result.map(({ count, nodes }) => [count, nodes.map(({ id }) => id)]), [
    [4, [1, 2, 3, 5]], [3, [1, 2, 7]],
  ]);
  assert.match(result[0].notes[1], /depth 1 <div class="panel"> 100x60.*depth 4 <div class="deep"> 100x60/);
  assert.equal(findings('card-ception', branch.slice(0, 3)).length, 0);

  const deep = Array.from({ length: 10 }, (_, index) => ({ parent: index, border }));
  assert.match(findings('card-ception', deep)[0].notes[1], /depth 7 .*and 2 more$/);
});

test('card-ception ignores badges, controls, matching backdrops and an unboxed page canvas', () => {
  for (const leaf of [{ class: 'pill', radius: 40 }, { class: 'badge', radius: 20 }]) {
    assert.equal(findings('card-ception', [...branch.slice(0, 2), { ...branch[2], ...leaf }]).length, 0);
  }
  for (const replacement of [
    { interactive: true, tag: 'button' }, { tag: 'input' },
    { background: 'rgba(255,255,255,.5)' }, { background: '#ddd', box: [0, 0, 1080, 720] },
  ]) {
    assert.equal(findings('card-ception', [...branch.slice(0, 2), { ...branch[2], ...replacement }, branch[3]]).length, 0);
  }
  assert.equal(findings('card-ception', [
    { border }, { parent: 1, background: '#ddd' }, { parent: 2, background: 'rgb(221 221 221 / 50%)' }, { parent: 3 },
  ]).length, 0);
});

test('card-ception excludes the document root and body even when the canvas box is short', () => {
  for (const root of [
    { tag: 'body', box: [0, 0, 1200, 0], background: '#ddd' },
    { tag: 'main', box: [0, 0, 1200, 100], background: '#ddd', border },
  ]) {
    const ir = scene(branch.slice(0, 3));
    Object.assign(ir.nodes[0], root);
    assert.deepEqual(check(ir).filter(({ lint }) => lint === 'card-ception'), []);
  }

  const ir = scene([
    { tag: 'body', box: [0, 0, 1200, 0], background: '#ddd' },
    { ...branch[0], parent: 1, position: 'absolute' },
    { ...branch[1], parent: 2 },
    { ...branch[2], parent: 3, background: '#eee' },
    { ...branch[3], parent: 4, text: 'Card content' },
  ]);
  ir.nodes[0].tag = 'html';
  const result = check(ir).filter(({ lint }) => lint === 'card-ception');
  assert.deepEqual(result.map(({ count, nodes }) => [count, nodes.map(({ id }) => id)]), [[3, [2, 3, 4]]]);
  ir.nodes[4].background = '#ddd';
  assert.deepEqual(check(ir).filter(({ lint }) => lint === 'card-ception'), []);
});

test('card-ception ignores small icon-only tiles and keeps cards with text', () => {
  const parents = branch.slice(0, 2);
  const tile = { ...branch[2], box: [20, 20, 40, 40] };
  const wrapper = { tag: 'span', parent: 3, box: [24, 24, 32, 32] };
  const graphic = { parent: 4, box: [28, 28, 24, 24] };
  for (const icon of [{ tag: 'img' }, { tag: 'svg' }, { role: 'img' }, { tag: 'icon' }]) {
    assert.deepEqual(findings('card-ception', [...parents, tile, wrapper, { ...graphic, ...icon }]), []);
  }
  const image = { ...graphic, tag: 'img' };
  for (const elements of [
    [{ ...tile, box: [20, 20, 64, 64], border }, { ...image, parent: 3 }],
    [{ ...tile, shadow: '0px 1px 4px black' }, { ...image, parent: 3 }],
  ]) assert.deepEqual(findings('card-ception', [...parents, ...elements]), []);

  for (const elements of [
    [tile, wrapper, image, { tag: 'span', parent: 4, text: 'Profile' }],
    [tile, { ...wrapper, role: 'img' }, { ...graphic, text: 'Visible image label' }],
    [{ ...tile, box: [20, 20, 65, 40] }, wrapper, image],
    [tile, wrapper],
  ]) {
    const result = findings('card-ception', [...parents, ...elements]);
    assert.deepEqual(result.map(({ count }) => count), [3]);
  }
});

const literal = (form, value, extra) => ({ file: 'src/card.jsx', line: 5, column: 7, form, value, ...extra });

test('token-leak groups source literals per file and ignores property definitions and token functions', () => {
  const styles = [
    literal('raw-color', '#fc0'),
    literal('inline', '8px'),
    literal('arbitrary', 'px-[13px]'),
    literal('raw-color', 'red', { file: 'src/other.css' }),
    literal('raw-color', '#bad', { property: '--brand' }),
    literal('arbitrary', 'hover:[--brand:red]'),
    literal('inline', 'var(--gap, 13px)'),
    literal('arbitrary', 'bg-[theme(colors.blue.500)]'),
  ];
  const result = findings('token-leak', [], { styles });
  assert.deepEqual(result.map(({ count }) => count), [3, 1]);
  assert.equal(result[0].locations[0].file, 'src/card.jsx');
  assert.deepEqual(result[0].nodes, []);
  assert.equal(findings('token-leak', [], { styles: styles.slice(4) }).length, 0);
});

test('token-leak applies independent screen thresholds and counts all pills as full', () => {
  const make = (radii, shadows, fonts) => Array.from({ length: Math.max(radii, shadows, fonts) }, (_, index) => ({
    radius: index < radii ? index + 1 : undefined,
    shadow: index < shadows ? `0px ${index + 1}px 2px black` : undefined,
    font: index < fonts ? { size: index + 12 } : undefined,
  }));
  const result = findings('token-leak', make(5, 4, 6));
  assert.deepEqual(result.map(({ count }) => count), [6, 5, 4]);
  assert.equal(findings('token-leak', make(4, 3, 5)).length, 0);
  assert.equal(findings('token-leak', [...make(3, 0, 0), ...[30, 99, 64].map(radius => ({ radius }))]).length, 0);
  assert.equal(findings('token-leak', [...make(4, 0, 0), ...[30, 99, 64].map(radius => ({ radius }))])[0].count, 5);
});

const primary = { tag: 'button', interactive: true, background: 'red' };

test('cta-fight finds saturated buttons and contrast-emphasis links in scrolling viewport windows', () => {
  const result = findings('cta-fight', [
    { ...primary, class: 'create', box: [20, 700, 90, 40] },
    { tag: 'a', role: 'link', class: 'buy', interactive: true, background: '#222', padding: [0, 8, 0, 8],
      box: [20, 1499, 90, 40] },
    { ...primary, class: 'save', box: [20, 2300, 90, 40] },
  ]);
  assert.equal(result.length, 1);
  assert.deepEqual(result[0].nodes.map(({ id }) => id), [1, 2]);
  assert.equal(result[0].count, 2);
  assert.equal(findings('cta-fight', [primary, { ...primary, box: [20, 820, 100, 60] }]).length, 0);
  assert.equal(findings('cta-fight', [primary]).length, 0);
  assert.equal(findings('cta-fight', [primary, { tag: 'section', background: '#333' },
    { ...primary, parent: 2, background: '#555' }]).length, 0);
});

test('cta-fight excludes selected and disabled nodes, state controls and unfilled links', () => {
  for (const other of [
    { ...primary, selected: true }, { ...primary, disabled: true },
    ...['tab', 'switch', 'checkbox', 'radio'].map(role => ({ ...primary, role })),
    { tag: 'a', role: 'link', interactive: true, background: 'blue' },
    { tag: 'a', role: 'link', interactive: true, padding: [4, 8, 4, 8] },
    { ...primary, background: 'rgb(255 0 0 / .99)' },
    { ...primary, background: '#eee' },
  ]) assert.equal(findings('cta-fight', [primary, other]).length, 0, JSON.stringify(other));
});

test('pale tints and near-black shades do not count as saturated', () => {
  assert.equal(findings('cta-fight', [
    { ...primary, background: '#1d4ed8' }, { ...primary, background: '#eff6ff' },
  ]).length, 0);
  assert.equal(findings('cta-fight', [
    { tag: 'section', background: 'black' },
    { ...primary, parent: 1 },
    { ...primary, parent: 1, background: '#10001b' },
  ]).length, 0);
  assert.equal(findings('decor-slop', [
    { text: 'Hello', backgroundImage: 'linear-gradient(90deg, #eff6ff, #faf5ff)' },
    { text: 'World', backgroundImage: 'linear-gradient(90deg, #170000, #000017)' },
  ]).length, 0);
});

test('alignment-drift checks corresponding edges and centers across rows and columns', () => {
  const first = { box: [16, 20, 100, 40] };
  const row = { box: [130, 23, 140, 40] };
  const column = { box: [20, 70, 110, 40] };
  assert.match(findings('alignment-drift', [first, row])[0].message, /3px in vertical/);
  assert.match(findings('alignment-drift', [first, column])[0].message, /4px in horizontal/);
  for (const x of [17, 21]) {
    assert.equal(findings('alignment-drift', [first, { ...column, box: [x, 70, 100, 40] }]).length, 1);
  }
  for (const x of [16.5, 16.9, 21.1]) {
    assert.equal(findings('alignment-drift', [first, { ...column, box: [x, 70, 100, 40] }]).length, 0);
  }
  assert.equal(findings('alignment-drift', [first, { box: [20, 70, 92, 40] }]).length, 0);
  assert.equal(findings('alignment-drift', [{ ...first, padding: [0, 0, 0, 4] }, column]).length, 0);
  assert.equal(findings('alignment-drift', [
    { ...first, border, background: '#ccc', padding: [0, 0, 0, 3] }, column, { parent: 1 },
  ]).length, 1);
});

test('alignment-drift measures content insets for unsurfaced siblings', () => {
  const label = { box: [1110, 20, 300, 20] };
  const row = { box: [1110, 44, 300, 24], padding: [0, 5, 0, 5] };
  const result = findings('alignment-drift', [label, row]);
  assert.equal(result.length, 1);
  assert.match(result[0].message, /5px in horizontal/);

  const inset = { border: [0, 0, 0, 1], padding: [0, 0, 0, 4] };
  assert.match(findings('alignment-drift', [
    label, { ...row, ...inset, box: [1110, 44, 285, 24] },
  ])[0].message, /5px in horizontal/);
  assert.deepEqual(findings('alignment-drift', [
    label, { ...row, ...inset, box: [1105, 44, 305, 24] },
  ]), []);
  assert.deepEqual(findings('alignment-drift', [label, { ...row, padding: [0, 12, 0, 12] }]), []);
  assert.deepEqual(findings('alignment-drift', [
    label, { ...row, background: '#ddd' }, { parent: 2 },
  ]), []);
});

test('alignment-drift ignores the hairline chrome of a flush sibling pair', () => {
  const chip = {
    tag: 'a', role: 'link', interactive: true, display: 'flex',
    box: [222.21875, 1551, 79.78125, 44], border: [1, 1, 1, 1], padding: [0, 12, 0, 12],
  };
  const star = { tag: 'button', role: 'button', interactive: true, display: 'grid', box: [328, 1551, 44, 44] };
  assert.deepEqual(findings('alignment-drift', [chip, star]), []);
  assert.match(findings('alignment-drift', [
    { ...chip, border: [2, 2, 2, 2] }, star,
  ])[0].message, /2px in vertical/);
  // An asymmetric inset pushes the content centre, so the same 1px is reported.
  assert.match(findings('alignment-drift', [
    { ...chip, padding: [3, 12, 0, 12] }, star,
  ])[0].message, /1px in vertical/);
});

test('alignment-drift skips inline, positioned, table and baseline participants', () => {
  const first = { box: [16, 20, 100, 40] };
  const second = { box: [20, 70, 110, 40] };
  for (const excluded of [
    { display: 'inline' }, { display: 'inline-block' }, { position: 'absolute' },
    { position: 'fixed' }, { tag: 'td' }, { display: 'table-row' },
  ]) assert.equal(findings('alignment-drift', [first, { ...second, ...excluded }]).length, 0);

  const flex = { display: 'flex', alignItems: 'baseline' };
  assert.equal(findings('alignment-drift', [flex, { ...first, parent: 1 },
    { parent: 1, box: [130, 23, 140, 40] }]).length, 0);
  assert.equal(findings('alignment-drift', [flex, { ...first, parent: 1 }, { ...second, parent: 1 }]).length, 1);
});

const copy = (characters, size, weight = 400, fields = {}) => ({
  text: 'a'.repeat(characters), font: { size, weight }, ...fields,
});

test('text-contrast reads the recorded ratio against the size and weight floor', () => {
  const dim = copy(12, 11, 500, { contrast: 3.06, color: 'rgb(85, 99, 108)' });
  const large = copy(12, 32, 400, { contrast: 3.2 });
  const bold = copy(12, 19, 700, { contrast: 2.9 });
  const readable = copy(12, 16, 400, { contrast: 4.5 });
  const result = findings('text-contrast', [dim, large, bold, readable]);
  assert.deepEqual(result.map(({ count, message }) => [count, message]), [
    [1, '1 text sits below the 3:1 contrast floor'],
    [1, '1 text sits below the 4.5:1 contrast floor'],
  ]);
  assert.match(result[1].notes[1], /^Lowest: 11px rgb\(85, 99, 108\) 3\.06:1$/);

  for (const skipped of [
    copy(12, 11, 400, { contrast: 1, disabled: true }),
    copy(12, 11, 400, { contrast: 1, backgroundClip: 'text' }),
    copy(12, 11, 400, { contrast: 1, text: undefined }),
  ]) assert.deepEqual(findings('text-contrast', [skipped]), []);
});

test('text-contrast reports the count but keeps the worst seven on the line', () => {
  const lines = Array.from({ length: 9 }, (_, index) => copy(4, 13, 400, { contrast: 2 + index / 100 }));
  const [finding] = findings('text-contrast', lines);
  assert.equal(finding.count, 9);
  assert.equal(finding.nodes.length, 7);
  assert.match(finding.notes[1], /and 2 more$/);
  assert.equal(finding.notes[1].match(/13px/g).length, 7);
});

test('hierarchy-flat uses character mode and respects both size and weight boundaries', () => {
  const heading = { tag: 'h1' };
  assert.match(findings('hierarchy-flat', [copy(20, 19.9, 400, heading), copy(60, 16)])[0].message, /too close/);
  assert.equal(findings('hierarchy-flat', [copy(20, 20, 400, heading), copy(60, 16)]).length, 0);
  assert.equal(findings('hierarchy-flat', [copy(20, 19.9), copy(60, 16)]).length, 1);
  assert.equal(findings('hierarchy-flat', [heading, copy(20, 19.9, 400, { parent: 1 }), copy(60, 16)]).length, 1);
  assert.match(findings('hierarchy-flat', [copy(41, 16, 600), copy(39, 16), copy(20, 24, 400, heading)])[0].message, /41%/);
  assert.deepEqual(findings('hierarchy-flat', [copy(40, 22, 600, heading), copy(60, 16)]), []);
  assert.deepEqual(findings('hierarchy-flat', [copy(60, 16, 599), copy(20, 24, 400, heading)]), []);
});

test('hierarchy-flat skips screens below 80 characters even when bold and flat', () => {
  assert.equal(findings('hierarchy-flat', [copy(79, 16, 600, { tag: 'h1' })]).length, 0);
  assert.equal(findings('hierarchy-flat', [copy(80, 16, 600, { tag: 'h1' })]).length, 2);
});

test('chrome-bloat counts the first desktop viewport and lets content cover panel cells', () => {
  const nav = { tag: 'nav', box: [0, 0, 1200, 448] };
  assert.equal(findings('chrome-bloat', [nav]).length, 1);
  assert.equal(findings('chrome-bloat', [{ ...nav, box: [0, 0, 1200, 440] }]).length, 0);
  assert.equal(findings('chrome-bloat', [{ ...nav, box: [0, 800, 1200, 600] }]).length, 0);
  assert.equal(findings('chrome-bloat', [nav], { width: 1023 }).length, 0);
  assert.equal(findings('chrome-bloat', [nav], { width: 1024 }).length, 1);
  for (const role of ['navigation', 'banner', 'complementary', 'contentinfo']) {
    assert.equal(findings('chrome-bloat', [{ role, box: nav.box },
      { tag: 'img', box: nav.box, parent: 1 }]).length, 1);
  }

  const surface = { border, box: [0, 0, 1200, 800] };
  const area = [0, 0, 1200, 360];
  assert.equal(findings('chrome-bloat', [surface, { parent: 1 }]).length, 1);
  for (const content of [
    { textBox: area }, ...['img', 'svg', 'canvas', 'video', 'input'].map(tag => ({ tag, box: area })),
    { interactive: true, box: area },
  ]) assert.equal(findings('chrome-bloat', [surface, { ...content, parent: 1 }]).length, 0);
  assert.equal(findings('chrome-bloat', [{ box: [0, 0, 1200, 800] }, { parent: 1 }]).length, 0);
});

test('affordance-lie flags topmost pointer nodes and hover nodes that draw a fill or border', () => {
  const result = findings('affordance-lie', [
    { class: 'outer', cursor: 'pointer' },
    { parent: 1, cursor: 'pointer' },
    { class: 'border', hover: true, border },
    { class: 'fill', hover: true, background: 'red' },
    { class: 'bare', hover: true },
  ]);
  assert.deepEqual(result.flatMap(({ nodes }) => nodes.map(({ id }) => id)).sort(), [1, 3, 4]);
  for (const fields of [{ tag: 'label' }, { label: true }, { disabled: true }, { interactive: true }]) {
    assert.equal(findings('affordance-lie', [{ cursor: 'pointer', ...fields }]).length, 0);
  }
  assert.equal(findings('affordance-lie', [
    { cursor: 'pointer' }, { parent: 1, interactive: true }, { parent: 2, hover: true, border },
  ]).length, 0);
});

test('an exempt pointer ancestor also shields descendants that inherit its cursor', () => {
  assert.equal(findings('affordance-lie', [
    { class: 'card', cursor: 'pointer' },
    { tag: 'h2', parent: 1, cursor: 'pointer', text: 'Plan' },
    { tag: 'p', parent: 1, cursor: 'pointer', text: 'Details' },
    { tag: 'button', parent: 1, interactive: true, text: 'Open' },
  ]).length, 0);
});

test('affordance-lie groups undersized mobile targets and honors text links, disabled controls and usable labels', () => {
  const options = { width: 390 };
  const small = { tag: 'button', interactive: true, box: [30, 30, 43, 44] };
  const result = findings('affordance-lie', [small, { ...small, box: [10, 10, 44, 43] }], options);
  assert.equal(result.length, 1);
  assert.equal(result[0].count, 2);
  assert.equal(findings('affordance-lie', [{ ...small, box: [0, 0, 44, 44] }], options).length, 0);
  assert.equal(findings('affordance-lie', [small], { width: 768 }).length, 0);
  assert.equal(findings('affordance-lie', [small], { width: 767.5 }).length, 1);
  assert.equal(findings('affordance-lie', [
    { tag: 'p', text: 'Read these details' },
    { ...small, tag: 'a', role: 'link', display: 'inline', parent: 1 },
    { ...small, disabled: true },
    { tag: 'label', box: [0, 0, 44, 44] },
    { ...small, tag: 'input', label: true, parent: 4 },
  ], options).length, 0);
  assert.equal(findings('affordance-lie', [
    { tag: 'label', box: [0, 0, 43, 44] }, { ...small, tag: 'input', label: true, parent: 1 },
  ], options).length, 1);
});

test('decor-slop checks effective blur and saturated gradient stops on text', () => {
  assert.equal(findings('decor-slop', [{ backdropFilter: 'brightness(2) blur(1px)' }]).length, 1);
  assert.equal(findings('decor-slop', [{ backdropFilter: 'blur(0px)' }]).length, 0);
  for (const fields of [{ position: 'fixed' }, { position: 'sticky' }, { tag: 'dialog' }, { role: 'dialog' }]) {
    assert.equal(findings('decor-slop', [{ backdropFilter: 'blur(8px)', ...fields }]).length, 0);
  }

  const backgroundImage = 'linear-gradient(90deg, rgb(255, 0, 0), orange 50%, hsl(40 100% 50%))';
  assert.equal(findings('decor-slop', [{ text: 'Hello', backgroundImage }]).length, 1);
  assert.equal(findings('decor-slop', [{ text: 'Hello', backgroundImage: 'linear-gradient(red, hsl(29 100% 50%))' }]).length, 0);
  assert.equal(findings('decor-slop', [{ text: 'Hello', backgroundImage: 'linear-gradient(red, hsl(30 100% 50%))' }]).length, 1);
  assert.equal(findings('decor-slop', [{ text: 'Hello', backgroundImage: 'linear-gradient(red, hsl(340 100% 50%))' }]).length, 0);
  assert.equal(findings('decor-slop', [{ text: 'Hello', backgroundImage: 'linear-gradient(red, #999)' }]).length, 0);
  assert.equal(findings('decor-slop', [{ text: 'Hello', backgroundImage: 'linear-gradient(red, #999), radial-gradient(blue, #aaa)' }]).length, 0);
  for (const fields of [{ tag: 'img', text: 'Art' }, { role: 'img', text: 'Art' }, { tag: 'div' }]) {
    assert.equal(findings('decor-slop', [{ backgroundImage, ...fields }]).length, 0);
  }
});

test('decor-slop detects opening emoji sequences without tagging digits and text punctuation', () => {
  for (const tag of ['h1', 'li', 'button']) {
    assert.equal(findings('decor-slop', [{ tag, text: '  👩‍💻 Heading' }]).length, 1);
    for (const prefix of ['1', '#', '*', '(c)', '(r)', '(tm)', 'Heading ✨']) {
      assert.equal(findings('decor-slop', [{ tag, text: prefix + ' Item' }]).length, 0, prefix);
    }
  }
  assert.equal(findings('decor-slop', [{ tag: 'h1', text: '1️⃣ Heading' }]).length, 1);
  assert.equal(findings('decor-slop', [{ tag: 'p', text: '✨ Regular copy' }]).length, 0);
  assert.equal(findings('decor-slop', [{ tag: 'li' }, { tag: 'span', parent: 1, text: '✨ Listing' }]).length, 1);
});

test('decor-slop sees an opening emoji in a child span when the parent also contains text', () => {
  for (const tag of ['h2', 'button']) {
    assert.equal(findings('decor-slop', [
      { tag, text: 'Features', name: '🚀 Features' }, { tag: 'span', parent: 1, text: '🚀' },
    ]).length, 1);
    assert.equal(findings('decor-slop', [
      { tag, text: '🚀', name: 'Features 🚀' }, { tag: 'span', parent: 1, text: 'Features' },
    ]).length, 0);
  }
});

test('only the last modal subtree is analyzed by viewport lints', () => {
  const ir = scene([
    ...branch,
    { tag: 'nav', box: [0, 0, 1200, 600] },
    primary, primary,
    { tag: 'dialog', modal: true, cursor: 'pointer' },
    { tag: 'h2', parent: 8, text: '✨ First dialog' },
    { tag: 'dialog', modal: true },
    { tag: 'h2', parent: 10, text: '✨ Last dialog' },
  ], { styles: [literal('raw-color', 'red')] });
  const result = check(ir);
  assert.deepEqual(result.map(({ lint }) => lint), ['token-leak', 'decor-slop']);
  assert.equal(result[1].nodes[0].id, 11);
});

test('keys stay stable across ports, screen ids, source lines, labels and box coordinates', () => {
  const ir = scene([
    ...branch,
    { ...primary, class: 'one', source: { file: 'Card.jsx', line: 7, column: 9 }, name: 'Open' },
    { ...primary, class: 'two' },
    { tag: 'h1', class: 'header', text: '✨ Heading' },
    { tag: 'nav', box: [0, 0, 1200, 480] },
    { class: 'fake action', cursor: 'pointer' },
    copy(80, 16, 600, { class: 'copy', contrast: 2.4 }),
    { class: 'row', display: 'flex' },
    { parent: 11, class: 'left', box: [0, 40, 100, 30] },
    { parent: 11, class: 'right', box: [120, 42, 100, 30] },
  ], { styles: [literal('arbitrary', 'p-[8px]', { file: 'src/my file.jsx' })] });
  const original = structuredClone(ir);
  const before = check(ir);
  assert.deepEqual(ir, original);
  assert.deepEqual([...new Set(before.map(({ lint }) => lint))],
    LINTS.filter(lint => !['raw-text', 'text-fit', 'transition-cover'].includes(lint))); // these read source only
  const revised = structuredClone(ir);
  revised.screens[0].url = revised.screens[0].url.replace('3000', '12345');
  revised.screens[0].id = 'new-id';
  for (const node of revised.nodes) {
    node.screen = 'new-id';
    node.box[0] += 4;
    node.box[1] += 8;
    if (node.source) node.source.line += 200;
    if (node.name) node.name += ' the report';
  }
  revised.styles[0].line += 15;
  revised.styles[0].column += 3;
  const keys = entries => entries.map(({ lint, key }) => [lint, key]);
  assert.deepEqual(keys(check(revised)), keys(before));
  assert.ok(before.every(({ key }) => !/\s/.test(key)));
  for (const entry of before) assert.ok(entry.locations.length && entry.help);
});

test('equal structural keys merge without losing distinct positions or lowering the baseline count', () => {
  const ir = scene([
    { ...primary, class: 'one' }, { ...primary, class: 'two' },
    { ...primary, class: 'one', box: [20, 820, 100, 60] },
    { ...primary, class: 'two', box: [20, 820, 100, 60] },
    { ...primary, class: 'two', box: [130, 820, 100, 60] },
  ]);
  const result = check(ir).filter(({ lint }) => lint === 'cta-fight');
  assert.equal(result.length, 1);
  assert.equal(result[0].count, 3);
  assert.match(result[0].message, /^3 /);
  assert.deepEqual(result[0].nodes.map(({ id }) => id), [1, 2, 3, 4, 5]);
});
