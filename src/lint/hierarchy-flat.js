import { ancestors, isHeading, screenFinding } from './shared.js';

// Small screens with little copy do not supply enough text to infer a hierarchy.
export const MIN_CHARACTERS = 80;
// A 25% size step makes the leading level visibly distinct from body copy.
export const MIN_HEADING_RATIO = 1.25;
// Semibold and heavier type should be reserved for emphasis.
export const BOLD_WEIGHT = 600;
export const MAX_BOLD_FRACTION = 0.4;

export function hierarchyFlat(context) {
  const { nodes, parent } = context;
  const sizes = new Map();
  const bold = [];
  let total = 0;
  let boldCount = 0;
  let largest;
  let heading;

  for (const node of nodes) {
    if (!node.text) continue;
    const length = [...node.text].length;
    total += length;
    if (node.font?.weight >= BOLD_WEIGHT) {
      boldCount += length;
      bold.push(node);
    }
    const size = node.font?.size;
    if (!(size > 0)) continue;
    const group = sizes.get(size) ?? { count: 0, node };
    group.count += length;
    sizes.set(size, group);
    if (!largest || size > largest.font.size) largest = node;
    if ((!heading || size > heading.font.size) && (isHeading(node) || [...ancestors(node, parent)].some(isHeading))) {
      heading = node;
    }
  }
  if (total < MIN_CHARACTERS) return [];

  const findings = [];
  const [bodySize, body] = [...sizes].sort(([a, first], [b, second]) => second.count - first.count || a - b)[0] ?? [];
  const lead = heading ?? largest;
  if (lead && lead.font.size / bodySize < MIN_HEADING_RATIO) {
    findings.push(screenFinding('hierarchy-flat', context, {
      scope: 'size',
      keyedBy: [],
      nodes: [...new Set([lead, body.node])],
      message: `Leading text at ${lead.font.size}px is too close to body text at ${bodySize}px`,
      notes: [`The minimum size ratio is ${MIN_HEADING_RATIO}`],
    }));
  }
  if (boldCount / total > MAX_BOLD_FRACTION) {
    findings.push(screenFinding('hierarchy-flat', context, {
      scope: 'weight',
      keyedBy: [],
      nodes: bold,
      message: `${Number((100 * boldCount / total).toFixed(2))}% of characters are semibold or heavier`,
      notes: [`The maximum is ${100 * MAX_BOLD_FRACTION}%`],
    }));
  }
  return findings;
}
