import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { launchBrowser } from '../src/runtime/browser.js';
import { annotate, readScreens, storybookUrls } from '../src/runtime/index.js';
import { findSource, sourceIndex } from '../src/runtime/source.js';

const fixtureUrl = new URL('./fixtures/runtime/page.html', import.meta.url);
const root = fileURLToPath(new URL('../', import.meta.url));
const desktop = { width: 1024, height: 500 };
const mobile = { width: 390, height: 600 };
let base;
let server;

before(async () => {
  const html = await readFile(fixtureUrl);
  server = createServer((request, response) => {
    const { pathname } = new URL(request.url, 'http://localhost');
    if (pathname === '/fixture') {
      response.setHeader('content-type', 'text/html; charset=utf-8');
      response.end(html);
    } else if (pathname === '/late') {
      setTimeout(() => response.end('Loaded after load'), 90);
    } else if (pathname === '/disconnect') {
      request.socket.destroy();
    } else if (pathname === '/empty-error') {
      response.writeHead(500).end();
    } else if (pathname === '/book/index.json') {
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify({ entries: {
        'input--docs': { id: 'input--docs', type: 'docs' },
        'input--large': { id: 'input--large', type: 'story' },
        'link--basic': { id: 'link--basic', type: 'story' },
      } }));
    } else if (pathname === '/bad/index.json') {
      response.end('{"stories":{}}');
    } else if (pathname === '/broken/index.json') {
      response.end('{');
    } else {
      response.writeHead(404).end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = 'http://127.0.0.1:' + server.address().port;
});

after(async () => {
  if (server?.listening) {
    server.close();
    await once(server, 'close');
  }
});

test('Storybook reads only stories from a mounted index', async () => {
  const expected = [
    base + '/book/iframe.html?id=input--large&viewMode=story',
    base + '/book/iframe.html?id=link--basic&viewMode=story',
  ];
  assert.deepEqual(await storybookUrls(base + '/book'), expected);
  assert.deepEqual(await storybookUrls(base + '/book/?ignored=yes#manager'), expected);
  await assert.rejects(storybookUrls(base + '/missing'), /index\.json.*HTTP 404/u);
  await assert.rejects(storybookUrls(base + '/bad'), /index\.json.*entries object/u);
  await assert.rejects(storybookUrls(base + '/broken'), /index\.json/u);
});

test('browser launch tries installed Chrome, then Playwright Chromium', async t => {
  const fallback = {};
  const launch = t.mock.method(chromium, 'launch', async options => {
    if (options.channel) throw new Error('Chrome unavailable');
    return fallback;
  });
  assert.equal(await launchBrowser(), fallback);
  assert.deepEqual(launch.mock.calls.map(call => call.arguments[0].channel), ['chrome', undefined]);

  launch.mock.mockImplementation(async () => { throw new Error('Missing browser'); });
  await assert.rejects(launchBrowser(), /Install Google Chrome or run npx playwright-core install chromium/u);
});

function location(file, line = 1, column = 1) {
  return { file, line, column };
}

const elements = [
  { ...location('src/Ignored.jsx'), tag: 'button', class: 'control  primary', text: 'Save' },
  { ...location('src/Only.jsx', 3, 2), tag: 'div', class: 'only' },
  { ...location('src/Left.jsx'), tag: 'div', class: 'tie', text: 'Identical' },
  { ...location('src/Right.jsx'), tag: 'div', class: 'tie', text: 'Identical' },
  { ...location('src/First.jsx'), tag: 'div', class: 'narrow', text: 'A different title' },
  { ...location('src/Exact.jsx', 5, 6), tag: 'div', class: 'narrow', text: 'Exact    text' },
  { ...location('src/None.jsx'), tag: 'div', class: 'none', text: 'Exact text' },
  { ...location('src/Strict.jsx'), tag: 'div', class: 'strict class' },
  { ...location('src/Outside.jsx', 2, 2), tag: 'div', class: 'outside' },
];

test('source mapping uses the first valid location inside the scan root', () => {
  const index = sourceIndex(elements);
  const explicit = { attribute: 'src/Sample.tsx:3:2' };
  const svelte = { svelte: { file: join(root, 'src/Sample.svelte'), line: 10, column: 9 } };
  const svelte4 = { svelte: { ...svelte.svelte, char: 123 } };
  const react = { react: { fileName: join(root, 'src/Sample.jsx'), lineNumber: 11, columnNumber: 10 } };
  const node = { tag: 'div', class: 'only' };
  assert.deepEqual(findSource(node, { ...explicit, ...svelte, ...react }, index, root), location('src/Sample.tsx', 3, 2));
  assert.deepEqual(findSource(node, { attribute: 'bad:0:0', ...svelte, ...react }, index, root), location('src/Sample.svelte', 10, 10));
  assert.deepEqual(findSource(node, svelte4, index, root), location('src/Sample.svelte', 11, 10));
  assert.deepEqual(findSource(node, { ...svelte, ...react, svelte: { ...svelte.svelte, file: join(root, '../Other.svelte') } }, index, root), location('src/Sample.jsx', 11, 10));
  assert.deepEqual(findSource(node, {}, index, root), location('src/Only.jsx', 3, 2));
  assert.equal(findSource({ tag: 'div', class: 'tie', text: 'Identical' }, {}, index, root), undefined);
});

test('runtime in real Chrome', async t => {
  const browser = await launchBrowser();
  t.after(() => browser.close());
  let closed = 0;
  let contextsClosed = 0;
  const screenshots = [];
  t.mock.method(chromium, 'launch', async () => ({
    async newContext(options) {
      const context = await browser.newContext(options);
      const close = context.close.bind(context);
      context.close = async () => {
        contextsClosed++;
        await close();
      };
      context.on('page', page => {
        const screenshot = page.screenshot.bind(page);
        page.screenshot = async options => {
          screenshots.push(await page.evaluate(() => {
            const overlay = Array.from(document.documentElement.children).find(element => element.shadowRoot);
            const boxes = overlay ? Array.from(overlay.shadowRoot.children, box => ({
              text: box.textContent,
              box: [box.style.left, box.style.top, box.style.width, box.style.height],
            })) : [];
            return { boxes, width: document.documentElement.scrollWidth };
          }));
          return screenshot(options);
        };
      });
      return context;
    },
    async close() { closed++; },
  }));
  let ir;

  await t.test('captures computed fields and skips unrendered nodes', async () => {
    ir = await readScreens({ urls: [base + '/fixture?scroll'], viewports: [desktop, mobile], elements, root });
    assert.deepEqual(ir.screens, [desktop, mobile].map(({ width, height }) => ({
      id: '/fixture?scroll@' + width + 'x' + height,
      name: '/fixture?scroll',
      url: base + '/fixture?scroll',
      width, height,
    })));
    const desktopNodes = ir.nodes.filter(node => node.screen === ir.screens[0].id);
    const mobileNodes = ir.nodes.filter(node => node.screen === ir.screens[1].id);
    const byClass = value => desktopNodes.find(node => node.class === value);
    assert.equal(desktopNodes[0].tag, 'body');
    assert.equal(desktopNodes[0].id, 1);
    assert.equal(Object.hasOwn(desktopNodes[0], 'parent'), false);
    for (const node of desktopNodes.slice(1)) assert.ok(node.parent < node.id);
    const button = byClass('control  primary');
    assert.deepEqual(button.box.slice(2), [175, 64]);
    assert.deepEqual(Object.fromEntries(Object.entries(button).filter(([key]) =>
      !['screen', 'box', 'id', 'parent', 'textBox'].includes(key))), {
      tag: 'button', class: 'control  primary', text: 'Save', role: 'button', name: 'Save changes',
      disabled: true, interactive: true, selected: true, hover: true,
      font: { family: 'Arial, sans-serif', size: 18, weight: 700, lineHeight: 24 },
      color: 'rgb(255, 255, 255)', background: 'rgb(0, 0, 0)', border: [2, 0, 3, 0],
      radius: 12, shadow: 'rgb(20, 30, 40) 0px 0px 4px 0px', backdropFilter: 'blur(3px)',
      padding: [5, 6, 7, 8], display: 'block', position: 'relative', cursor: 'pointer',
      contrast: 21, source: location('src/Explicit.jsx', 11, 5),
    });
    assert.equal(button.parent, byClass('layout').id);
    assert.ok(button.textBox[2] > 0 && button.textBox[2] < button.box[2]);
    assert.equal(byClass('layout').alignItems, 'baseline');

    assert.equal(byClass('heading').role, 'heading');
    assert.equal(byClass('heading').text, 'A short here');
    assert.equal(byClass('heading').name, 'A short heading here');
    assert.equal(byClass('very-long').name.length, 80);
    assert.equal(byClass('label').label, true);
    assert.equal(byClass('email').label, true);
    assert.equal(byClass('email').name, 'Email');
    assert.equal(byClass('email').role, 'textbox');
    assert.equal(byClass('custom-tab').role, 'tab');
    assert.equal(byClass('custom-tab').interactive, true);
    assert.equal(byClass('custom-tab').selected, true);
    assert.equal(byClass('tabindex').interactive, true);
    assert.equal(byClass('negative-tabindex').interactive, undefined);
    assert.equal(byClass('no-href').interactive, undefined);
    assert.equal(byClass('current').role, 'link');
    assert.equal(byClass('current').selected, true);
    assert.equal(byClass('checked').role, 'checkbox');
    assert.equal(byClass('checked').selected, true);
    assert.equal(byClass('checked').name, 'Show details');
    assert.equal(byClass('select').role, 'combobox');
    assert.equal(byClass('modal').role, 'dialog');
    assert.equal(byClass('modal').modal, true);
    assert.equal(byClass('banner').role, 'banner');
    assert.equal(byClass('navigation').role, 'navigation');
    assert.equal(byClass('main').role, 'main');
    assert.equal(byClass('footer').role, 'contentinfo');

    assert.equal(byClass('gradient').backgroundClip, 'text');
    assert.match(byClass('gradient').backgroundImage, /^linear-gradient\(/u);
    assert.equal(byClass('gradient').contrast, undefined);
    assert.equal(byClass('over-image').contrast, undefined);
    assert.equal(byClass('opaque-background').contrast, 21);
    assert.equal(byClass('alpha-background').contrast, 5.28);
    assert.equal(byClass('hover-choice').hover, true);
    assert.equal(byClass('always').hover, undefined);
    assert.equal(byClass('parent-hover').hover, undefined);
    assert.equal(byClass('hover-child').hover, true);
    assert.equal(byClass('desktop-hover').hover, true);
    assert.equal(mobileNodes.find(node => node.class === 'desktop-hover').hover, undefined);
    assert.equal(byClass('mode').text, 'true/false/none/0s');
    assert.equal(mobileNodes.find(node => node.class === 'mode').text, 'true/true/none/0s');
    assert.deepEqual(byClass('float').box, [26, 1050, 180, 80]);
    assert.equal(byClass('float').radius, 90);
    assert.equal(byClass('visible-child').parent, byClass('main').id);
    assert.equal(byClass('illustration').tag, 'svg');
    for (const value of ['visibility', 'zero', 'not-displayed', 'not-opaque', 'sr-only', 'svg-internal', 'template-child']) {
      assert.equal(byClass(value), undefined, value);
    }
    assert.ok(!desktopNodes.some(node => ['head', 'style', 'template', 'script'].includes(node.tag)));
    assert.deepEqual(byClass('svelte4').source, location('src/Svelte4.svelte', 3, 5));
    assert.deepEqual(byClass('svelte5').source, location('src/Svelte5.svelte', 3, 5));
    assert.deepEqual(byClass('react').source, location('src/React.jsx', 4, 2));
    assert.deepEqual(byClass('outside').source, location('src/Outside.jsx', 2, 2));
    assert.deepEqual(byClass('only').source, location('src/Only.jsx', 3, 2));
    assert.deepEqual(byClass('narrow').source, location('src/Exact.jsx', 5, 6));
    for (const value of ['tie', 'none', 'strict   class']) assert.equal(byClass(value).source, undefined, value);
    assert.equal(closed, 1);
    assert.equal(contextsClosed, 2);
  });

  await t.test('handles file names and waits for requests started after load', async () => {
    const result = await readScreens({ urls: [fixtureUrl.href, base + '/fixture?late'], viewports: [desktop] });
    assert.equal(result.screens[0].name, 'page.html');
    assert.equal(result.screens[1].name, '/fixture?late');
    assert.equal(result.nodes.find(node => node.class === 'late').text, 'Loaded after load');
  });

  await t.test('writes full-page screenshots at their recorded viewport and box coordinates', async sub => {
    const temporary = await mkdtemp(join(tmpdir(), 'lowchrome-'));
    sub.after(() => rm(temporary, { force: true, recursive: true }));
    const node = ir.nodes.find(node => node.class === 'float');
    const diagnostics = [{ lint: 'decor-slop', nodes: [{ screen: node.screen, id: node.id }] }];
    const path = join(temporary, 'annotated.png');
    const files = await annotate({ ir, diagnostics, path });
    assert.deepEqual(files, [join(temporary, 'annotated-1.png'), join(temporary, 'annotated-2.png')]);
    assert.deepEqual(screenshots.map(shot => shot.boxes), [[{
      text: 'decor-slop', box: ['26px', '1050px', '180px', '80px'],
    }], []]);
    assert.ok(screenshots[1].width > mobile.width);
    for (const [index, file] of files.entries()) {
      const png = await readFile(file);
      assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
      assert.equal(png.readUInt32BE(16), screenshots[index].width);
      assert.ok(png.readUInt32BE(20) >= 1200);
    }
    assert.deepEqual(await annotate({ ir: { ...ir, screens: [ir.screens[0]] }, diagnostics, path }), [path]);
  });

  await t.test('rejects HTTP and navigation failures, closing each context and browser', async () => {
    const start = [closed, contextsClosed];
    await assert.rejects(readScreens({ urls: [base + '/missing'], viewports: [desktop] }), /Could not read .*\/missing: HTTP 404/u);
    await assert.rejects(readScreens({ urls: [base + '/empty-error'], viewports: [desktop] }), /Could not read .*\/empty-error: HTTP 500/u);
    await assert.rejects(readScreens({ urls: [base + '/disconnect'], viewports: [desktop] }), /Could not read .*\/disconnect: (?:page\.goto: )?net::ERR_/u);
    await assert.rejects(annotate({
      ir: { screens: [{ id: 'missing', url: base + '/missing', ...desktop }], nodes: [] },
      diagnostics: [], path: 'unused.png',
    }), /HTTP 404/u);
    assert.equal(closed, start[0] + 4);
    assert.equal(contextsClosed, start[1] + 4);
    assert.equal(browser.contexts().length, 0);
  });
});
