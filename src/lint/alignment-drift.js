import { describe, screenFinding } from './shared.js';

// Treat subpixel rounding as alignment, and distinguish small nudges from intentional offsets.
export const ALIGN_TOLERANCE = 0.5;
export const MIN_DRIFT = 1;
export const MAX_DRIFT = 5;
// A 1px border or padding of one sibling does not visibly offset its text, but a 2px inset does.
export const MIN_CONTENT_DRIFT = 2;

const tableInternals = new Set(['caption', 'col', 'colgroup', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr']);
const eligible = node => !/^(inline(?:[- ]|$)|table-)/.test(node.display ?? '')
  && node.position !== 'absolute' && node.position !== 'fixed'
  && !tableInternals.has(node.tag);

function axisEdges(node, axis) {
  const start = node.box[axis];
  return [start, start + node.box[axis + 2]];
}

function contentEdges(node, axis, [start, end]) {
  const leading = axis === 0 ? 3 : 0;
  const trailing = axis === 0 ? 1 : 2;
  return [
    start + (node.border?.[leading] ?? 0) + (node.padding?.[leading] ?? 0),
    end - (node.border?.[trailing] ?? 0) - (node.padding?.[trailing] ?? 0),
  ];
}

function drift(first, second, container, surface) {
  const compareContent = !surface(first) && !surface(second);
  for (const axis of [0, 1]) {
    const [firstAlong, firstEnd] = axisEdges(first, 1 - axis);
    const [secondAlong, secondEnd] = axisEdges(second, 1 - axis);
    if (Math.min(firstEnd, secondEnd) - Math.max(firstAlong, secondAlong) > ALIGN_TOLERANCE) continue;
    if (axis === 1 && /\bbaseline$/.test(container.alignItems ?? '')) continue;

    const firstBox = axisEdges(first, axis);
    const secondBox = axisEdges(second, axis);
    if (Math.max(firstBox[0], secondBox[0]) >= Math.min(firstBox[1], secondBox[1])) continue;

    const [a, b] = compareContent ? contentEdges(first, axis, firstBox) : firstBox;
    const [c, d] = compareContent ? contentEdges(second, axis, secondBox) : secondBox;
    const centerDelta = Math.abs((a + b) / 2 - (c + d) / 2);
    const nearest = Math.min(Math.abs(a - c), Math.abs(b - d));
    if (nearest < MIN_DRIFT || nearest > MAX_DRIFT) continue;

    // A shared outer span already sets the center, even when padding misaligns the content.
    const sameOuterSpan = compareContent && Math.abs(firstBox[0] - secondBox[0]) <= ALIGN_TOLERANCE
      && Math.abs(firstBox[1] - secondBox[1]) <= ALIGN_TOLERANCE;
    if (centerDelta <= ALIGN_TOLERANCE && !sameOuterSpan) continue;
    // Flush boxes with agreed centres differ only by the hairline chrome of one sibling, which the eye reads as aligned.
    if (sameOuterSpan && centerDelta <= ALIGN_TOLERANCE && nearest < MIN_CONTENT_DRIFT) continue;
    return { direction: axis === 0 ? 'horizontal' : 'vertical', distance: nearest };
  }
  return null;
}

export function alignmentDrift(context) {
  const { nodes, parent, surface } = context;
  const siblings = new Map();
  for (const node of nodes) {
    const container = parent(node);
    if (!container || !eligible(node)) continue;
    if (!siblings.has(container)) siblings.set(container, []);
    siblings.get(container).push(node);
  }

  const findings = [];
  for (const [container, children] of siblings) {
    for (const [index, first] of children.entries()) {
      for (let next = index + 1; next < children.length; next++) {
        const second = children[next];
        const offset = drift(first, second, container, surface);
        if (!offset) continue;
        findings.push(screenFinding('alignment-drift', context, {
          nodes: [first, second],
          message: `Siblings drift ${Number(offset.distance.toFixed(2))}px in ${offset.direction} alignment`,
          notes: [`Shared parent is ${describe(container)}`],
        }));
      }
    }
  }
  return findings;
}
