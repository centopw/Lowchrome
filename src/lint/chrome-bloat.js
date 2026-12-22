import { ancestors, DESKTOP_MIN_WIDTH, screenFinding } from './shared.js';

// Desktop chrome should leave a substantial share of the first viewport for content.
export const MAX_CHROME_FRACTION = 0.55;
// Sampling near the spacing scale captures panels without rasterizing individual pixels.
export const CELL_SIZE = 8;

const landmarks = new Set(['navigation', 'banner', 'complementary', 'contentinfo']);
const media = new Set(['img', 'svg', 'canvas', 'video']);
const controls = new Set(['button', 'input', 'select', 'textarea']);
const isLandmark = node => landmarks.has(node.role) || node.tag === 'nav' || node.tag === 'aside';

// Return the index of the first sample at or after a pixel position, including the last partial cell.
function cellIndex(position, extent) {
  const full = Math.floor(extent / CELL_SIZE);
  const remainder = extent - full * CELL_SIZE;
  const partialCenter = extent - remainder / 2;
  if (remainder && position > partialCenter) return full + 1;
  return Math.max(0, Math.min(full, Math.ceil(position / CELL_SIZE - 0.5)));
}

function cellRect([x, y, width, height], layer, screen) {
  const left = cellIndex(x, screen.width);
  const right = cellIndex(x + width, screen.width);
  const top = cellIndex(y, screen.height);
  const bottom = cellIndex(y + height, screen.height);
  return left < right && top < bottom ? { left, right, top, bottom, layer } : null;
}

function span(start, end, extent) {
  return (Math.min(extent, end * CELL_SIZE) - Math.min(extent, start * CELL_SIZE)) / extent;
}

// Runs between box edges have identical cell coverage, so large viewports need no pixel buffer.
function chromeFraction(rectangles, screen) {
  const yEdges = [...new Set(rectangles.flatMap(({ top, bottom }) => [top, bottom]))].sort((a, b) => a - b);
  let fraction = 0;
  for (let index = 1; index < yEdges.length; index++) {
    const y = yEdges[index - 1];
    const rowHeight = span(y, yEdges[index], screen.height);
    const events = rectangles.filter(({ top, bottom }) => top <= y && bottom > y)
      .flatMap(({ left, right, layer }) => [[left, layer, 1], [right, layer, -1]])
      .sort(([a], [b]) => a - b);
    const coverage = { landmark: 0, surface: 0, content: 0 };
    let last = 0;
    for (const [x, layer, change] of events) {
      if (coverage.landmark || (coverage.surface && !coverage.content)) {
        fraction += span(last, x, screen.width) * rowHeight;
      }
      coverage[layer] += change;
      last = x;
    }
  }
  return fraction;
}

export function chromeBloat(context) {
  const { nodes, screen, parent, surface } = context;
  if (screen.width < DESKTOP_MIN_WIDTH) return [];

  const rectangles = [];
  const chrome = [];
  for (const node of nodes) {
    const landmark = isLandmark(node);
    if (landmark || surface(node)) {
      const rect = cellRect(node.box, landmark ? 'landmark' : 'surface', screen);
      if (rect) {
        rectangles.push(rect);
        chrome.push(node);
      }
    }
    if (landmark || [...ancestors(node, parent)].some(isLandmark)) continue;
    if (node.textBox) {
      const text = cellRect(node.textBox, 'content', screen);
      if (text) rectangles.push(text);
    }
    if (node.interactive || controls.has(node.tag) || media.has(node.tag) || node.role === 'img') {
      const rect = cellRect(node.box, 'content', screen);
      if (rect) rectangles.push(rect);
    }
  }

  const fraction = chromeFraction(rectangles, screen);
  if (fraction - MAX_CHROME_FRACTION <= Number.EPSILON) return [];
  return [screenFinding('chrome-bloat', context, {
    nodes: chrome,
    keyedBy: [],
    message: `Chrome occupies ${Number((fraction * 100).toFixed(2))}% of the first viewport`,
    notes: [`The maximum is ${100 * MAX_CHROME_FRACTION}%`],
  })];
}
