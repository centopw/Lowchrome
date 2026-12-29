import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contrast, over, parseColor, toHsl } from '../src/color.js';
import { parseIr, serializeIr } from '../src/ir.js';

const header = { version: 0, producer: 'test' };
const screen = { id: 'screen', name: '/dashboard', width: 1200, height: 800 };
const node = { screen: 'screen', id: 1, tag: 'body', box: [0, 0, 1200, 800] };
const style = { file: 'src/card.jsx', line: 1, column: 4, form: 'arbitrary', value: 'p-[13px]' };
const jsonl = (...records) => records.map(record => JSON.stringify(record)).join('\n');

test('IR handles forward references, spaced lines and future record kinds', () => {
  const child = { ...node, tag: 'main', id: 2, parent: 1, future: true };
  const input = jsonl(header, { node: child }, { future: { value: 5 } }, { style }, { screen }, { node });
  const ir = parseIr(input.replaceAll('\n', '\r\n\r\n'));
  assert.deepEqual(ir, { ...header, styles: [style], motions: [], native: [], screens: [screen], nodes: [child, node] });
  assert.deepEqual(parseIr(serializeIr(ir)), ir);
  assert.equal(serializeIr(parseIr(jsonl(header))), jsonl(header) + '\n');
});

test('IR rejects invalid input at the physical line where it originates', () => {
  const bad = [
    ['', /line 1:.*header/],
    [jsonl({ ...header, version: 1 }), /line 1:.*version/],
    [jsonl({ version: 0 }), /line 1:.*producer/],
    [jsonl(header) + '\n\n{', /line 3:.*JSON/],
    [jsonl(header, { node: { ...node, tag: undefined } }), /line 2:.*node.tag/],
    [jsonl(header, { node: { ...node, id: 1.5 } }), /line 2:.*node.id/],
    [jsonl(header, { node: { ...node, box: [0, 0, 1] } }), /line 2:.*node.box/],
    [jsonl(header, { node }).replace('1200', '1e3000'), /line 2:.*node.box/],
    [jsonl(header, { node: { ...node, textBox: [0, 0, null, 2] } }), /line 2:.*node.textBox/],
    [jsonl(header, { screen: { ...screen, height: undefined } }), /line 2:.*screen.height/],
    [jsonl(header, { style: { ...style, column: undefined } }), /line 2:.*style.column/],
    [jsonl(header, { style: { ...style, form: 'other' } }), /line 2:.*style.form/],
    [jsonl(header, { node }), /line 2:.*unknown screen/],
    [jsonl(header, { screen }, { node: { ...node, parent: 99 } }), /line 3:.*unknown parent/],
    [jsonl(header, { screen }, { node: { ...node, parent: 1 } }), /line 3:.*cyclic/],
    [jsonl(header, { screen }, { node }, { node }), /line 4:.*duplicate node id/],
  ];
  for (const [input, error] of bad) assert.throws(() => parseIr(input), error, input);

  assert.deepEqual(parseIr(jsonl(header, { screen }, { node }, { screen: { ...screen, id: 'other' } },
    { node: { ...node, screen: 'other' } })).nodes.map(({ id }) => id), [1, 1]);
});

test('parseColor reads CSS hex forms and resolves named colors case insensitively', () => {
  assert.deepEqual(parseColor(' #f08 '), { r: 255, g: 0, b: 136, a: 1 });
  assert.deepEqual(parseColor('#f088'), { r: 255, g: 0, b: 136, a: 136 / 255 });
  assert.deepEqual(parseColor('#08090a'), { r: 8, g: 9, b: 10, a: 1 });
  assert.deepEqual(parseColor('#08090a00'), { r: 8, g: 9, b: 10, a: 0 });
  assert.deepEqual(parseColor('RebeccaPurple'), { r: 102, g: 51, b: 153, a: 1 });
  assert.deepEqual(parseColor('transparent'), { r: 0, g: 0, b: 0, a: 0 });
  assert.deepEqual(parseColor('darkslategrey'), parseColor('darkslategray'));
});

test('parseColor reads comma and space RGB and HSL, hue units and alpha', () => {
  const halfRed = { r: 255, g: 0, b: 0, a: 0.5 };
  for (const css of [
    'rgba(255, 0, 0, .5)', 'rgb(100% 0% 0% / 50%)', 'hsl(1turn 100% 50% / .5)',
    'hsla(400grad, 100%, 50%, 50%)', 'hsl(0rad 100% 50% / .5)', 'color(srgb 1 0 0 / 50%)',
  ]) assert.deepEqual(parseColor(css), halfRed, css);

  assert.deepEqual(parseColor('rgb(300 -10 0 / 2)'), { r: 255, g: 0, b: 0, a: 1 });
  assert.deepEqual(parseColor('hsl(-120deg 100% 50%)'), parseColor('blue'));
  for (const css of ['currentcolor', 'var(--red)', '#ff', '#section', 'rgb(1 2)', 'rgb(,0,1)', 'color(display-p3 1 0 0)']) {
    assert.equal(parseColor(css), null, css);
  }
});

test('parseColor converts OKLab and OKLCH to the same sRGB color', () => {
  const lab = parseColor('oklab(62.795536% 0.224863 0.125846 / 25%)');
  const lch = parseColor('oklch(0.62795536 0.2576833 29.23389 / .25)');
  for (const color of [lab, lch]) {
    assert.ok(Math.abs(color.r - 255) < 0.01);
    assert.ok(color.g < 0.01);
    assert.ok(color.b < 0.01);
    assert.equal(color.a, 0.25);
  }
});

test('colors composite with alpha and compute sRGB luminance contrast and HSL', () => {
  const black = parseColor('black');
  const white = parseColor('white');
  assert.equal(contrast(black, white), 21);
  assert.equal(contrast(white, white), 1);
  assert.deepEqual(over(parseColor('rgb(255 0 0 / 50%)'), white), { r: 255, g: 127.5, b: 127.5, a: 1 });
  assert.deepEqual(over(parseColor('transparent'), parseColor('transparent')), { r: 0, g: 0, b: 0, a: 0 });
  assert.deepEqual(toHsl(parseColor('lime')), { h: 120, s: 1, l: 0.5 });
  assert.deepEqual(toHsl(white), { h: 0, s: 0, l: 1 });
});
