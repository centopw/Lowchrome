import { over, parseColor } from '../color.js';

// Match the mobile and desktop viewport classes used by the IR.
export const MOBILE_WIDTH_LIMIT = 768;
export const DESKTOP_MIN_WIDTH = 1024;
// A canvas spans nearly the whole viewport on both axes.
export const CANVAS_FRACTION = 0.9;
// Allow space for a small icon and its padding while keeping larger image panels as surfaces.
export const MAX_ICON_TILE_SIZE = 64;
// Require half the sRGB channel range so pale tints and near-black shades stay subdued.
export const MIN_SRGB_CHROMA = 255 / 2;
// Keep lists readable in CLI output on wide screens.
export const MAX_NOTE_ITEMS = 7;

const canvas = { r: 255, g: 255, b: 255, a: 1 };
const interactiveTags = new Set(['button', 'input', 'select', 'textarea']);
const interactiveRoles = new Set(['button', 'textbox', 'combobox', 'checkbox', 'radio', 'switch', 'tab', 'slider']);
const iconTags = new Set(['img', 'svg', 'icon']);

export const isHeading = node => node.role === 'heading' || /^h[1-6]$/.test(node.tag);
export const isButton = node => node.role === 'button' || node.tag === 'button';
export const isLink = node => node.role === 'link' || node.tag === 'a';
export const isDialog = node => node.modal || node.role === 'dialog' || node.role === 'alertdialog' || node.tag === 'dialog';
export const hasBorder = node => Array.isArray(node.border) && node.border.some(width => width > 0);
export const hasImage = node => node.backgroundImage && node.backgroundImage !== 'none' && node.backgroundClip !== 'text';
export const isSaturated = ({ r, g, b }) => Math.max(r, g, b) - Math.min(r, g, b) >= MIN_SRGB_CHROMA;
export const describe = node => `<${node.tag}${node.class ? ` class=${JSON.stringify(node.class)}` : ''}>`;

export function viewportClass({ width }) {
  if (width < MOBILE_WIDTH_LIMIT) return 'mobile';
  return width >= DESKTOP_MIN_WIDTH ? 'desktop' : 'tablet';
}

const encode = part => encodeURIComponent(JSON.stringify(part).slice(1, -1));
const screenLabel = screen => `${screen.name} (${screen.width}x${screen.height})`;

export function* ancestors(node, parent) {
  for (let current = parent(node); current; current = parent(current)) yield current;
}

function isIconTile(tile, children) {
  const [, , width, height] = tile.box;
  if (width > MAX_ICON_TILE_SIZE || height > MAX_ICON_TILE_SIZE) return false;

  let graphic = false;
  const pending = [tile];
  while (pending.length) {
    const node = pending.pop();
    if (node.text?.trim()) return false;
    graphic ||= iconTags.has(node.tag) || node.role === 'img';
    const parts = children.get(node) ?? [];
    // Wrapper nodes must lead to a single graphic. Inside it, only text disqualifies the tile.
    if (!graphic && parts.length !== 1) return false;
    for (const part of parts) pending.push(part);
  }
  return graphic;
}

export function screenContext(screen, all) {
  const byId = new Map(all.map(node => [node.id, node]));
  const parent = node => byId.get(node.parent);
  const children = new Map();
  const fills = new Map();
  const backdrops = new Map();
  const surfaces = new Set();

  let modal;
  for (const node of all) {
    const container = parent(node);
    if (container) {
      if (!children.has(container)) children.set(container, []);
      children.get(container).push(node);
    }
    if (node.modal) modal = node;
    fills.set(node, node.backgroundClip === 'text' ? null : parseColor(node.background));
  }

  // Cache the effective color including the node's own fill. Images make it unknown.
  function painted(node) {
    const chain = [];
    while (node && !backdrops.has(node)) {
      chain.push(node);
      node = parent(node);
    }
    let result = node ? backdrops.get(node) : canvas;
    for (const current of chain.reverse()) {
      const fill = fills.get(current);
      if (hasImage(current)) result = null;
      else if (fill?.a === 1) result = fill;
      else if (fill?.a && result) result = over(fill, result);
      backdrops.set(current, result);
    }
    return result;
  }

  const backdrop = node => painted(parent(node));
  for (const node of all) {
    // The document canvas can be painted even when its root has no layout height.
    if (!parent(node) || node.tag === 'body') continue;
    if (!children.has(node) || node.interactive || interactiveTags.has(node.tag) || interactiveRoles.has(node.role)) continue;
    const outlined = node.border?.length === 4 && node.border.every(width => width > 0);
    const shadow = node.shadow && node.shadow !== 'none';
    if (!outlined && !shadow) {
      const [, , width, height] = node.box;
      if (!hasBorder(node) && width >= CANVAS_FRACTION * screen.width && height >= CANVAS_FRACTION * screen.height) continue;
      const behind = backdrop(node);
      const fill = fills.get(node);
      const distinctFill = fill?.a && (!behind || fill.r !== behind.r || fill.g !== behind.g || fill.b !== behind.b);
      if (!hasImage(node) && !distinctFill) continue;
    }
    if (!isIconTile(node, children)) surfaces.add(node);
  }

  const active = new Set();
  if (modal) {
    const pending = [modal];
    while (pending.length) {
      const node = pending.pop();
      active.add(node);
      for (const child of children.get(node) ?? []) pending.push(child);
    }
  }

  return {
    screen, children, parent, backdrop,
    root: modal ?? all.find(node => !parent(node)),
    nodes: modal ? all.filter(node => active.has(node)) : all,
    fill: node => fills.get(node), surface: node => surfaces.has(node),
  };
}

function signature(node, parent) {
  const path = [node, ...ancestors(node, parent)].reverse();
  return path.map(part => `${encode(part.tag)}=${encode(part.class ?? '')}`).join('/');
}

export function screenFinding(lint, context, { nodes = [], message, count, notes = [], scope = '', keyedBy = nodes }) {
  const { screen, parent, root } = context;
  const location = screenLabel(screen);
  const anchors = keyedBy.length || !root ? keyedBy : [root];
  const paths = [...new Set(anchors.map(node => signature(node, parent)))].sort();
  const key = [encode(screen.name), viewportClass(screen), encode(scope), ...paths].join(':');
  return {
    lint, key, message, ...(count === undefined ? {} : { count }),
    locations: nodes.length ? nodes.map(node => {
      const label = node.name ? JSON.stringify(node.name) : undefined;
      return node.source ? { ...node.source, ...(label ? { label } : {}) }
        : { screen: `${location} ${describe(node)}`, ...(label ? { label } : {}) };
    }) : [{ screen: location }],
    notes: [location, ...notes],
    nodes: nodes.map(node => ({ screen: screen.id, id: node.id })),
  };
}

export function sourceKey(file) {
  return encode(file);
}

// One finding per source file, counted so an allow file can hold a baseline.
export function sourceFindings(lint, entries, message, note) {
  const files = new Map();
  for (const entry of entries) {
    if (!files.has(entry.file)) files.set(entry.file, []);
    files.get(entry.file).push(entry);
  }
  return [...files].map(([file, found]) => ({
    lint,
    key: sourceKey(file),
    count: found.length,
    message: message(found.length),
    locations: found.map(({ line, column, value }) => ({ file, line, column, label: value })),
    notes: [note(found)],
    nodes: [],
  }));
}

export function listNote(label, items) {
  const remaining = items.length - MAX_NOTE_ITEMS;
  const values = items.slice(0, MAX_NOTE_ITEMS).join(', ');
  return `${label}${values}${remaining > 0 ? `, and ${remaining} more` : ''}`;
}
