import { listNote, screenFinding, sourceKey } from './shared.js';

// A small set of radii, shadows and type sizes keeps the design scale recognizable.
export const MAX_RADII = 4;
export const MAX_SHADOWS = 3;
export const MAX_FONT_SIZES = 5;
// At half the short side the shape is already a pill or circle.
export const FULL_RADIUS_FRACTION = 0.5;

export function sourceTokenLeak(styles) {
  const files = new Map();
  for (const style of styles) {
    if (style.property?.trim().startsWith('--') || /(?:^|:)\[--[\w-]+:/.test(style.value)
        || /(?:^|[^\w-])(?:var|theme)\s*\(/i.test(style.value)) continue;
    if (!files.has(style.file)) files.set(style.file, []);
    files.get(style.file).push(style);
  }
  return [...files].map(([file, entries]) => ({
    lint: 'token-leak',
    key: sourceKey(file),
    count: entries.length,
    message: `${entries.length} source ${entries.length === 1 ? 'literal bypasses' : 'literals bypass'} the token scale`,
    locations: entries.map(({ line, column, value }) => ({ file, line, column, label: value })),
    notes: [listNote('Source literals include ', entries.map(({ value }) => value))],
    nodes: [],
  }));
}

export function screenTokenLeak(context) {
  const scales = [
    ['radii', MAX_RADII, node => {
      if (!(node.radius > 0)) return undefined;
      const full = Math.min(node.box[2], node.box[3]) * FULL_RADIUS_FRACTION;
      return node.radius >= full ? 'full' : node.radius;
    }],
    ['shadows', MAX_SHADOWS, node => node.shadow !== 'none' ? node.shadow : undefined],
    ['font sizes', MAX_FONT_SIZES, node => node.font?.size],
  ];

  const findings = [];
  for (const [scale, limit, read] of scales) {
    const values = new Map();
    for (const node of context.nodes) {
      const value = read(node);
      if (value !== undefined && !values.has(value)) values.set(value, node);
    }
    if (values.size > limit) {
      findings.push(screenFinding('token-leak', context, {
        scope: scale,
        keyedBy: [],
        nodes: [...values.values()],
        count: values.size,
        message: `${values.size} distinct ${scale} (max ${limit})`,
        notes: [listNote('Distinct values include ', [...values.keys()])],
      }));
    }
  }
  return findings;
}
