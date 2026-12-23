import { listNote, screenFinding, sourceFindings } from './shared.js';

// A small set of radii, shadows and type sizes keeps the design scale recognizable.
export const MAX_RADII = 4;
export const MAX_SHADOWS = 3;
export const MAX_FONT_SIZES = 5;
// At half the short side the shape is already a pill or circle.
export const FULL_RADIUS_FRACTION = 0.5;

export function sourceTokenLeak(styles) {
  const literals = styles.filter(style => !(style.property?.trim().startsWith('--') || /(?:^|:)\[--[\w-]+:/.test(style.value)
    || /(?:^|[^\w-])(?:var|theme)\s*\(/i.test(style.value)));
  return sourceFindings('token-leak', literals,
    count => `${count} source ${count === 1 ? 'literal bypasses' : 'literals bypass'} the token scale`,
    entries => listNote('Source literals include ', entries.map(({ value }) => value)));
}

// One scale serves the whole app, so native sizes are counted across files.
export const NATIVE_SCALES = [
  ['text_size', 'text sizes', MAX_FONT_SIZES],
  ['rounded', 'corner sizes', MAX_RADII],
];
export const nativeKey = property => `native:${property}`;

export function nativeTokenLeak(native) {
  return NATIVE_SCALES.flatMap(([property, label, limit]) => {
    const values = new Map();
    for (const entry of native) {
      if (entry.property === property && !values.has(entry.value)) values.set(entry.value, entry);
    }
    if (values.size <= limit) return [];
    const sorted = [...values.values()].sort((a, b) => a.value - b.value);
    return [{
      lint: 'token-leak',
      key: nativeKey(property),
      count: values.size,
      message: `${values.size} distinct ${label} in the app's source (max ${limit})`,
      locations: sorted.map(({ file, line, column, value }) => ({ file, line, column, label: value })),
      notes: [listNote('Distinct values include ', sorted.map(({ value }) => value))],
      nodes: [],
    }];
  });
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
