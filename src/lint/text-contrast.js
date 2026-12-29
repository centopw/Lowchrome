import { listNote, MAX_NOTE_ITEMS, screenFinding } from './shared.js';

// WCAG AA: normal text needs 4.5:1. Large text is 18pt, or 14pt when bold, and needs 3:1.
export const TEXT_CONTRAST = 4.5;
export const LARGE_TEXT_CONTRAST = 3;
export const LARGE_TEXT_SIZE = 24;
export const LARGE_BOLD_SIZE = 18.66;
export const LARGE_BOLD_WEIGHT = 700;

const floorFor = ({ size, weight }) => (
  size >= LARGE_TEXT_SIZE || (size >= LARGE_BOLD_SIZE && weight >= LARGE_BOLD_WEIGHT)
    ? LARGE_TEXT_CONTRAST : TEXT_CONTRAST
);

export function textContrast(context) {
  const low = new Map();
  for (const node of context.nodes) {
    // The capture leaves contrast unmeasured when the text sits on an image or a gradient, and on disabled controls.
    if (!node.text || !node.font?.size || typeof node.contrast !== 'number' || node.disabled) continue;
    // Gradient text paints with the gradient, so the computed colour says nothing about it.
    if (node.backgroundClip === 'text') continue;
    const floor = floorFor(node.font);
    if (node.contrast >= floor) continue;
    const group = low.get(floor) ?? [];
    group.push(node);
    low.set(floor, group);
  }

  return [...low].map(([floor, nodes]) => {
    const worst = [...nodes].sort((first, second) => first.contrast - second.contrast);
    return screenFinding('text-contrast', context, {
      scope: floor === TEXT_CONTRAST ? 'normal' : 'large',
      keyedBy: [],
      nodes: worst.slice(0, MAX_NOTE_ITEMS),
      count: nodes.length,
      message: `${nodes.length} text ${nodes.length === 1 ? 'sits' : 'sit'} below the ${floor}:1 contrast floor`,
      notes: [listNote('Lowest: ', worst.map(node => `${node.font.size}px ${node.color} ${node.contrast}:1`))],
    });
  });
}
