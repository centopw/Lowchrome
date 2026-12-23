import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { parseIr, serializeIr } from '../src/ir.js';
import { check, unchecked } from '../src/lint/index.js';
import { pictureFacts } from '../src/picture/index.js';
import { readSource } from '../src/static/index.js';

const exec = promisify(execFile);
const at = path => fileURLToPath(new URL(path, import.meta.url));
const run = (...args) => exec(process.execPath, [at('../bin/lowchrome.js'), ...args], { timeout: 60_000 })
  .then(result => ({ ...result, code: 0 }), error => error);

async function folder(t) {
  const dir = await mkdtemp(join(tmpdir(), 'lowchrome-native-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

// Lines as [text, left, top, width], 14 points high.
function picture(lines, options = {}) {
  const read = {
    width: 800, height: 600, density: 1,
    lines: lines.map(([text, x, y, width = 100, confidence = 1]) => ({ text, confidence, box: [x, y, width, 14] })),
  };
  const { screen, nodes } = pictureFacts({ path: 'app.png', id: 'app.png', name: 'app.png', read, ...options });
  return { version: 0, producer: 'test', styles: [], native: [], screens: [screen], nodes };
}
const found = ir => check(ir).map(({ lint, count, nodes }) => [lint, count, nodes.map(({ id }) => id)]);

test('gpui source reports wrapping text, literal colours and nothing for safe rows', async () => {
  const { styles, native } = await readSource(at('./fixtures/native'));
  assert.deepEqual(styles.map(({ value, property }) => [value, property]), [['#1a2b3c', 'bg']]);
  const facts = property => native.filter(entry => entry.property === property).map(({ line, value }) => [line, value]);
  assert.deepEqual(facts('wrapping-text'), [
    [7, 'item.name'], [11, 'item.name'], [12, '`${item.count} open`'],
  ]);
  assert.deepEqual(facts('rounded').sort(), [[6, '6'], [7, '3']]);
  assert.deepEqual(facts('text_size'), [[7, '11']]);
  const result = check({ styles, native, screens: [], nodes: [] });
  assert.deepEqual(result.map(({ lint, count }) => [lint, count]), [['token-leak', 1], ['text-fit', 3]]);
});

test('native sizes are counted across files and survive an IR round trip', () => {
  const entry = (file, value) => ({ file, line: 1, column: 1, property: 'text_size', value });
  const ir = {
    version: 0, producer: 'test', styles: [], screens: [], nodes: [],
    native: [10, 11, 12, 13, 14].flatMap(size => [entry('a.js', String(size)), entry('b.js', String(size))]),
  };
  assert.deepEqual(check(ir), []);
  ir.native.push(entry('b.js', '9.5'));
  const [leak] = check(parseIr(serializeIr(ir)));
  assert.equal(leak.count, 6);
  assert.equal(leak.locations[0].label, '9.5');
});

test('picture text that is code, a path or Markdown is reported, plain labels are not', () => {
  const raw = ['## Team', 'lead ## Notes', '**Bold** claim', '$ make all', '$cd/srv/app', 'read:/srv/app/tools/run', 'cd /srv/app', 'a && b', '[py] run',
    '/srv/app/tools/run', 'git diff --stat', '[docs](https://example.com)'];
  const plain = ['Issue #12', '5 * 3 * 2', 'Save & close', 'Yes / no', '$20 a month', 'https://example.com/a/b', 'C# notes', 'and/or', '[1] Smith',
    'before -- after', '~/code/app'];
  const ir = picture([...raw, ...plain].map((text, index) => [text, index * 150 % 750, index * 25]));
  assert.deepEqual(found(ir), [['raw-text', raw.length, raw.map((_, index) => index + 1)]]);
});

test('picture repeats need long identical neighbours', () => {
  const list = text => [0, 1, 2].map(index => [text, 20, index * 30]);
  assert.deepEqual(found(picture(list('planner for the team'))), [['raw-text', 3, [1, 2, 3]]]);
  assert.deepEqual(found(picture(list('In progress'))), []);
  assert.deepEqual(found(picture([...list('planner for the team').slice(0, 2), ['Something else', 20, 60]])), []);
});

test('picture overlap and stray edges are reported, spacing and indents are not', () => {
  assert.deepEqual(found(picture([['First line', 20, 20], ['Second line', 20, 30]])), [['text-fit', 2, [1, 2]]]);
  assert.deepEqual(found(picture([['First line', 20, 20], ['Second line', 20, 33]])), []);
  const rows = lefts => lefts.map((left, index) => [`Row ${'abcdefgh'[index]}`, left, index * 30]);
  assert.deepEqual(found(picture(rows([20, 20, 24, 20]))), [['alignment-drift', 1, [3]]]);
  assert.deepEqual(found(picture(rows([20, 21, 20, 20.5]))), []);
  assert.deepEqual(found(picture(rows([20, 20, 20, 24, 24]))), []);
  assert.deepEqual(found(picture(rows([20, 24]))), []);
  // Recognition rounds positions more coarsely in a wide window.
  const wide = picture(rows([20, 20, 22.2, 20]));
  assert.equal(found(wide).length, 1);
  wide.screens[0].width = 1470;
  assert.deepEqual(found(wide), []);
});

test('picture facts use the scale, the area and the confidence', () => {
  const lines = [['Inside', 100, 100], ['Outside', 500, 100], ['Unsure', 100, 140, 100, 0.3]];
  const { screens, nodes } = picture(lines, { scale: 2, area: [0, 0, 300, 300] });
  assert.deepEqual(nodes.map(({ text, box }) => [text, box]), [['Inside', [50, 50, 50, 7]]]);
  assert.deepEqual([screens[0].width, screens[0].height], [400, 300]);
  assert.equal(picture(lines, { path: 'app@2x.png' }).screens[0].width, 400);
  assert.throws(() => picture(lines, { area: [700, 500, 10, 10] }), /nothing was checked/);
});

test('a picture says what it could not show', () => {
  assert.match(unchecked(picture([['Hello', 0, 0]]))[0], /look at the picture/);
  assert.deepEqual(unchecked({ native: [], screens: [] }), []);
});

test('native source without a picture never passes', async t => {
  const dir = await folder(t);
  await writeFile(join(dir, 'main.js'), "import { div } from 'gpui-kit';\nexport const view = () => div().h(20);\n");
  const clean = await run(dir);
  assert.equal(clean.code, 3);
  assert.match(clean.stdout, /0 errors \(source only\)\n {2}= not checked: how the native app looks/);
  await writeFile(join(dir, 'main.js'), 'export const view = 1;\n');
  assert.equal((await run(dir)).code, 0);
});

test('picture options are validated', async t => {
  const dir = await folder(t);
  for (const [reason, ...args] of [
    [/require --image/, '--area', '0,0,10,10'],
    [/invalid area/, '--image', 'a.png', '--area', '0,0,10'],
    [/invalid image scale/, '--image', 'a.png', '--image-scale', '0'],
  ]) {
    const { code, stderr } = await run(dir, ...args);
    assert.equal(code, 2);
    assert.match(stderr, reason);
  }
});

test('real pictures: one with known faults, one clean, one unreadable', { skip: process.platform !== 'darwin' && 'needs macOS' }, async t => {
  const dir = await folder(t);
  const shot = name => at(`./fixtures/picture/${name}@2x.png`);
  await writeFile(join(dir, 'broken.png'), 'not a picture');
  const [faulty, clean, broken, missing] = await Promise.all([
    run(dir, '--image', shot('faulty'), '--annotate', join(dir, 'marked.png'), '--json'),
    run(dir, '--image', shot('clean')),
    run(dir, '--image', join(dir, 'broken.png')),
    run(dir, '--image', join(dir, 'missing.png')),
  ]);
  assert.equal(faulty.code, 1, faulty.stderr);
  const { diagnostics, pictures } = JSON.parse(faulty.stdout);
  assert.equal(pictures, 1);
  assert.deepEqual(diagnostics.map(({ lint, count }) => [lint, count]),
    [['alignment-drift', 1], ['raw-text', 4], ['raw-text', 3], ['text-fit', 2]]);
  assert.equal(clean.code, 0, clean.stdout);
  assert.match(clean.stdout, /0 errors across 1 picture \(estimated\)\n {2}= not checked: /);
  assert.equal(broken.code, 2);
  assert.match(broken.stderr, /not a readable picture/);
  assert.equal(missing.code, 2);
});
