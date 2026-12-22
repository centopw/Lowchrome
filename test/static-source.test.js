import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { readSource } from '../src/static/index.js';

const root = fileURLToPath(new URL('fixtures/static/', import.meta.url));

test('finds source literals in every supported extension at their original coordinates', async () => {
  const { styles } = await readSource(root);
  const records = styles.map(({ file, line, column, form, value, property }) =>
    [file, line, column, form, value, ...(property ? [property] : [])]);

  assert.deepEqual(records, [
    ['Badge.jsx', 2, 4, 'arbitrary', 'bg-[#fed]'],
    ['Badge.jsx', 2, 27, 'arbitrary', 'text-[12px]'],
    ['Badge.jsx', 2, 55, 'arbitrary', 'border-[7px]'],
    ['Badge.jsx', 3, 13, 'arbitrary', 'mb-[5px]'],
    ['Badge.jsx', 3, 26, 'arbitrary', 'mb-[6px]'],
    ['Badge.jsx', 5, 35, 'raw-color', '#face', 'stroke'],
    ['Card.tsx', 3, 53, 'inline', '13', 'padding'],
    ['Card.tsx', 3, 63, 'inline', '-8px', 'top'],
    ['Card.tsx', 3, 140, 'inline', '#cafe', 'backgroundColor'],
    ['View.svelte', 2, 19, 'arbitrary', 'm-[23px]'],
    ['View.svelte', 4, 36, 'arbitrary', 'm-[24px]'],
    ['View.svelte', 5, 8, 'arbitrary', 'm-[25px]'],
    ['View.svelte', 5, 43, 'inline', '#123', 'color'],
    ['View.svelte', 6, 12, 'arbitrary', 'm-[26px]'],
    ['View.svelte', 6, 39, 'arbitrary', 'm-[27px]'],
    ['View.svelte', 8, 14, 'raw-color', 'rgb(3 4 5)', 'color'],
    ['View.vue', 2, 17, 'arbitrary', 'p-[22px]'],
    ['View.vue', 5, 32, 'arbitrary', 'w-[20px]'],
    ['View.vue', 6, 18, 'arbitrary', 'text-[#123]'],
    ['View.vue', 6, 53, 'inline', '21px', 'padding'],
    ['View.vue', 8, 30, 'raw-color', 'oklch(40% 0.2 42)', 'color'],
    ['helpers.js', 1, 27, 'arbitrary', 'w-[15px]'],
    ['helpers.js', 1, 85, 'arbitrary', 'w-[18px]'],
    ['helpers.ts', 2, 38, 'arbitrary', 'p-[19px]'],
    ['site.css', 2, 33, 'raw-color', '#ff8080', 'color'],
    ['site.css', 2, 70, 'raw-color', '#fed', 'background'],
    ['site.css', 3, 28, 'raw-color', 'rebeccapurple', 'border'],
    ['site.css', 4, 15, 'arbitrary', 'min-h-[17px]'],
    ['site.css', 4, 28, 'arbitrary', 'aria-[checked=true]:p-[6px]'],
    ['site.html', 1, 54, 'arbitrary', 'p-[13px]'],
    ['site.html', 1, 95, 'inline', '9px', 'padding'],
    ['site.html', 4, 145, 'arbitrary', 'data-[state=open]:m-[14px]'],
    ['site.html', 5, 20, 'raw-color', 'hsl(20 80% 40%)', 'color'],
    ['site.html', 6, 12, 'raw-color', '#f80', 'fill'],
    ['site.html', 6, 55, 'raw-color', 'gold', 'stop-color'],
    ['site.html', 7, 13, 'arbitrary', '[padding-block:7px]', 'padding-block'],
    ['site.html', 7, 53, 'arbitrary', '[&>p]:[padding-block:3px]', 'padding-block'],
  ]);
});

test('indexes literal classes and own text with opening-tag coordinates', async () => {
  const { elements } = await readSource(root);
  assert.deepEqual(elements, [
    { file: 'Badge.jsx', line: 5, column: 21, tag: 'svg' },
    { file: 'Badge.jsx', line: 5, column: 43, tag: 'use' },
    { file: 'Card.tsx', line: 3, column: 10, tag: 'article', class: 'box', text: 'Read & that' },
    { file: 'Card.tsx', line: 4, column: 10, tag: 'b', text: 'this' },
    { file: 'View.svelte', line: 6, column: 1, tag: 'p', class: 'm-[26px]', text: '😀' },
    { file: 'View.svelte', line: 6, column: 26, tag: 'span', class: 'm-[27px]', text: 'Svelte' },
    { file: 'View.vue', line: 5, column: 3, tag: 'p', class: 'lead', text: '😀' },
    { file: 'View.vue', line: 5, column: 22, tag: 'i', class: 'w-[20px]', text: 'Vue' },
    { file: 'site.html', line: 1, column: 1, tag: 'a', class: 'page p-[13px]', text: 'Read & that' },
    { file: 'site.html', line: 2, column: 8, tag: 'b', text: 'this' },
    {
      file: 'site.html', line: 4, column: 1, tag: 'div',
      class: 'grid-cols-[1fr_2fr] w-[60%] w-[calc(100%-2px)] p-[var(--space)] bg-[theme(colors.brand)] data-[state=open]: data-[state=open]:block data-[state=open]:m-[14px]',
    },
    { file: 'site.html', line: 6, column: 1, tag: 'svg' },
    { file: 'site.html', line: 6, column: 37, tag: 'stop' },
    {
      file: 'site.html', line: 7, column: 1, tag: 'div',
      class: '[padding-block:7px] [--tone:#bad] [&>p] [&>p]:[padding-block:3px]',
    },
  ]);
});
