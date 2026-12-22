import { basename, format, parse } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchBrowser, withPage } from './browser.js';
import { captureScreen } from './capture.js';
import { findSource, sourceIndex } from './source.js';

export async function readScreens({ urls, viewports, elements = [], root = process.cwd() }) {
  const screens = [];
  const nodes = [];
  const screenIds = new Map();
  const index = sourceIndex(elements);
  const addresses = new Map(urls.map(value => {
    const url = new URL(value);
    return [url.href, url];
  }));
  const sizes = new Map(viewports.map(size => [size.width + 'x' + size.height, size]));
  if (!addresses.size || !sizes.size) return { screens, nodes };

  const browser = await launchBrowser();
  try {
    for (const [url, address] of addresses) {
      const name = address.protocol === 'file:'
        ? basename(fileURLToPath(address))
        : address.pathname + address.search;
      for (const [size, viewport] of sizes) {
        const baseId = name + '@' + size;
        const occurrence = (screenIds.get(baseId) ?? 0) + 1;
        screenIds.set(baseId, occurrence);
        const id = occurrence === 1 ? baseId : baseId + '#' + occurrence;
        const captured = await withPage(browser, url, viewport, page => page.evaluate(captureScreen));
        screens.push({ id, name, url, width: viewport.width, height: viewport.height });
        for (const entry of captured) {
          const node = { screen: id, ...entry.node, source: findSource(entry.node, entry.hints, index, root) };
          nodes.push(Object.fromEntries(Object.entries(node).filter(([, value]) => value !== undefined)));
        }
      }
    }
    return { screens, nodes };
  } finally {
    await browser.close();
  }
}

export async function storybookUrls(base) {
  const directory = new URL(base);
  directory.pathname = directory.pathname.replace(/\/?$/u, '/');
  const indexUrl = new URL('index.json', directory);
  try {
    const response = await fetch(indexUrl, { signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const { entries } = await response.json();
    if (!entries || typeof entries !== 'object' || Array.isArray(entries)) {
      throw new Error('index.json must contain an entries object');
    }
    return Object.entries(entries).flatMap(([key, entry]) => {
      if (entry?.type !== 'story') return [];
      const url = new URL('iframe.html', directory);
      url.searchParams.set('id', entry.id ?? key);
      url.searchParams.set('viewMode', 'story');
      return [url.href];
    });
  } catch (error) {
    throw new Error('Could not read Storybook index at ' + indexUrl + ': ' + error.message, { cause: error });
  }
}

export async function annotate({ ir, diagnostics, path }) {
  const screens = ir.screens.filter(screen => screen.url);
  if (!screens.length) return [];

  const byScreen = new Map();
  for (const diagnostic of diagnostics) {
    for (const { screen, id } of diagnostic.nodes) {
      if (!byScreen.has(screen)) byScreen.set(screen, new Map());
      const byNode = byScreen.get(screen);
      if (!byNode.has(id)) byNode.set(id, new Set());
      byNode.get(id).add(diagnostic.lint);
    }
  }
  const targets = new Map();
  for (const node of ir.nodes) {
    const lints = byScreen.get(node.screen)?.get(node.id);
    if (lints) {
      if (!targets.has(node.screen)) targets.set(node.screen, []);
      targets.get(node.screen).push({ box: node.box, label: [...lints].join(', ') });
    }
  }

  const files = [];
  const browser = await launchBrowser();
  try {
    const { dir, name } = parse(path);
    for (const screen of screens) {
      const file = screens.length === 1 ? path : format({ dir, name: name + '-' + (files.length + 1), ext: '.png' });
      await withPage(browser, screen.url, screen, async page => {
        const boxes = targets.get(screen.id);
        if (boxes?.length) await page.evaluate(drawBoxes, boxes);
        await page.screenshot({ path: file, type: 'png', fullPage: true, animations: 'disabled' });
      });
      files.push(file);
    }
    return files;
  } finally {
    await browser.close();
  }
}

function drawBoxes(boxes) {
  const host = document.createElement('div');
  const root = document.documentElement;
  host.setAttribute('aria-hidden', 'true');
  host.popover = 'manual';
  host.style.cssText = [
    'all: initial !important',
    'position: absolute !important',
    'left: 0 !important',
    'top: 0 !important',
    'width: ' + root.scrollWidth + 'px !important',
    'height: ' + root.scrollHeight + 'px !important',
    'overflow: clip !important',
    'z-index: 2147483647 !important',
    'pointer-events: none !important',
  ].join(';');
  const overlay = host.attachShadow({ mode: 'open' });
  for (const { box: [x, y, width, height], label } of boxes) {
    const outline = document.createElement('div');
    Object.assign(outline.style, {
      position: 'absolute', boxSizing: 'border-box',
      left: x + 'px', top: y + 'px', width: width + 'px', height: height + 'px',
      border: '2px solid #d11a42',
    });
    const caption = document.createElement('span');
    caption.textContent = label;
    Object.assign(caption.style, {
      position: 'absolute', left: '0', top: y < 20 ? '0' : '-20px', height: '18px',
      whiteSpace: 'nowrap', padding: '0 4px', font: '12px/18px monospace',
      color: 'white', background: '#a31032',
    });
    outline.append(caption);
    overlay.append(outline);
  }
  root.append(host);
  host.showPopover();
}
