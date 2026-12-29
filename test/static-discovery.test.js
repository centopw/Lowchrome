import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { readSource } from '../src/static/index.js';

async function workspace(t, files) {
  const root = await mkdtemp(join(tmpdir(), 'lowchrome-static-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await Promise.all(Object.entries(files).map(async ([file, value]) => {
    const path = join(root, file);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, value);
  }));
  return root;
}

const css = '.x { color: #efd; }';

test('uses tracked and unignored untracked paths when inside Git', async t => {
  const root = await workspace(t, {
    '.gitignore': 'ignored.css\ntracked.css\n',
    'project/clean.css': '.x { color: var(--color); }',
    'project/ignored.css': css,
    'project/ok.css': css,
    'project/odd\nname.css': css,
    'project/tracked.css': css,
    'project/deleted.css': css,
    'outside.css': css,
  });
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '-f', 'project/tracked.css', 'project/deleted.css'], { cwd: root });
  await rm(join(root, 'project/deleted.css'));
  const { styles, checkedFiles } = await readSource(join(root, 'project'));
  assert.deepEqual(styles.map(style => style.file), ['odd\nname.css', 'ok.css', 'tracked.css']);
  assert.deepEqual(checkedFiles, ['clean.css', 'odd\nname.css', 'ok.css', 'tracked.css']);
});

test('walks a non-Git directory without build output, dot directories or symlinks', async t => {
  const root = await workspace(t, {
    'src/keep.css': css,
    'src/ignore.txt': css,
    '.cache/fake.css': css,
    'build/fake.css': css,
    'dist/fake.css': css,
    'src/node_modules/fake.css': css,
    'empty/note.txt': 'No source files',
  });
  await symlink(join(root, 'src/keep.css'), join(root, 'linked.css'));
  const { styles, checkedFiles } = await readSource(root);
  assert.deepEqual(styles.map(style => style.file), ['src/keep.css']);
  assert.deepEqual(checkedFiles, ['src/keep.css']);
  assert.deepEqual(await readSource(join(root, 'empty')), {
    styles: [], elements: [], motions: [], checkedFiles: [], native: [],
  });
  await assert.rejects(readSource(join(root, 'missing')), { code: 'ENOENT' });
});

test('keeps CRLF and UTF-16 coordinates through nested framework expressions', async t => {
  const root = await workspace(t, {
    'App.svelte': [
      '  <div style="color: {color}; padding: 5px">😀',
      "    <img class={cn(condition > 0 && 'p-[4px]')}/>",
      '  </div>',
    ].join('\r\n'),
    'App.vue': '<template><p>😀 <a style="color:#bad">Text</a></p></template>\r\n',
  });
  const { styles, elements } = await readSource(root);
  assert.deepEqual(styles, [
    { file: 'App.svelte', line: 1, column: 40, form: 'inline', value: '5px', property: 'padding' },
    { file: 'App.svelte', line: 2, column: 38, form: 'arbitrary', value: 'p-[4px]' },
    { file: 'App.vue', line: 1, column: 33, form: 'inline', value: '#bad', property: 'color' },
  ]);
  assert.deepEqual(elements.find(element => element.tag === 'a'),
    { file: 'App.vue', line: 1, column: 17, tag: 'a', text: 'Text' });
});

test('ignores token shorthand, unitless React numbers and comparison operators', async t => {
  const root = await workspace(t, {
    'App.tsx': '<div className="bg-[--brand] bg-[color:--brand] bg-[color:var(--brand)] p-[8px]" style={{ lineHeight: 1.5, strokeWidth: 2, borderImageWidth: 1, borderWidth: 2, fontSize: 13 }} />',
    'App.svelte': '<p>{a < b ? 1 : 2}</p>\n<p>{a<b ? 1 : 2}</p>\n{#if count < max}<span class="next">Next</span>{/if}',
    'App.vue': '<template>\n<p>{{ a < b ? 1 : 2 }}</p>\n<span class="next">Next</span>\n</template>',
  });
  const { styles, elements } = await readSource(root);
  assert.deepEqual(styles.map(({ value, property }) => [value, property]), [
    ['p-[8px]', undefined], ['2', 'borderWidth'], ['13', 'fontSize'],
  ]);
  assert.deepEqual(elements.map(({ file, tag }) => [file, tag]), [
    ['App.svelte', 'p'], ['App.svelte', 'p'], ['App.svelte', 'span'],
    ['App.tsx', 'div'], ['App.vue', 'p'], ['App.vue', 'span'],
  ]);
});

test('classifies arbitrary Tailwind values by their CSS literals', async t => {
  const cases = [
    ['grid-cols-[auto_1fr]', false],
    ['grid-cols-[minmax(0,1fr)_2fr]', false],
    ['transition-[width]', false],
    ["content-['']", false],
    ["content-['13px_#f00']", false],
    ['bg-[url(/a.png)]', false],
    ['bg-[url(/icons/1rem.svg#f00)]', false],
    ['[mask-type:luminance]', false],
    ['[grid-area:tan]', false],
    ['duration-[250ms]', false],
    ['w-[length:--column_13px]', false],
    ['p-[13px]', true],
    ['bg-[#f00]', true],
    ['w-[347px]', true],
    ['grid-cols-[minmax(3ch,1fr)_2fr]', true],
    ['w-[24svw]', true],
    ['bg-[red]', true],
    ['bg-[color:rebeccapurple]', true],
    ['bg-[rgb(255_0_0)]', true],
    ['bg-[linear-gradient(red,blue)]', true],
  ];
  const root = await workspace(t, {
    'index.html': `<div class="${cases.map(([token]) => token).join(' ')}"></div>`,
  });
  const { styles } = await readSource(root);
  const reported = new Set(styles.map(style => style.value));
  for (const [token, leaks] of cases) {
    await t.test(token, () => assert.equal(reported.has(token), leaks));
  }
});
