import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseIr, serializeIr } from '../src/ir.js';
import { check } from '../src/lint/index.js';
import { readSource } from '../src/static/index.js';

const scan = async name => {
  const source = await readSource(fileURLToPath(new URL(`fixtures/motion/${name}/`, import.meta.url)));
  return { source, findings: check({ ...source, screens: [], nodes: [] }) };
};

const summary = findings => findings.map(({ lint, count, locations }) => [lint, count,
  locations.map(({ file, line, column, label }) => [file, line, column, label])]);

test('a view-transition-name on a generated box is reported where it is declared', async () => {
  const { findings } = await scan('broken');
  assert.deepEqual(summary(findings), [
    ['transition-cover', 1, [['Tabs.jsx', 2, 31, 'tab']]],
    ['transition-cover', 2, [
      ['style.css', 7, 3, 'nav-active'],
      ['style.css', 14, 3, 'tab-bar'],
    ]],
  ]);
  assert.match(findings[0].message, /^1 named ::before or ::after box paints over its text$/);
  assert.match(findings[1].message, /^2 named ::before or ::after boxes paint over their text$/);
  assert.match(findings[0].notes[0], /::view-transition-old\(name\) \{ display: none; \}/);
  for (const finding of findings) assert.match(finding.help, /Name the element that holds the text/);
});

test('naming the row, hiding the old copy and naming nothing stays clean', async () => {
  const { source, findings } = await scan('fixed');
  assert.deepEqual(findings, []);
  assert.deepEqual(source.motions.map(({ selector, value }) => [selector, value]), [
    ['.sidebar .nav-active', 'nav-active'],
    ['.phone-tabs .tab', 'tab-bar'],
    ['.tab-badge', 'none'],
  ]);
});

test('motion facts replay through the IR without changing the finding', async () => {
  const { source, findings } = await scan('broken');
  const ir = { version: 0, producer: 'test', styles: source.styles, motions: source.motions, screens: [], nodes: [] };
  assert.deepEqual(parseIr(serializeIr(ir)).motions, source.motions);
  assert.deepEqual(check(parseIr(serializeIr(ir))), findings);
});
