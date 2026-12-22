import { contrast } from '../color.js';
import { isButton, isLink, isSaturated, screenFinding } from './shared.js';

// A viewport should communicate one primary action.
export const MAX_PRIMARY_ACTIONS = 1;
// Against a solid backdrop, this fill contrast supplies emphasis without saturation.
export const MIN_FILL_CONTRAST = 3;

const stateRoles = new Set(['tab', 'switch', 'checkbox', 'radio']);

function hasEmphasis(node, { fill, backdrop }) {
  if (node.disabled || node.selected || stateRoles.has(node.role)) return false;
  if (!isButton(node) && !(isLink(node) && node.interactive && node.padding?.some(side => side > 0))) return false;
  const color = fill(node);
  if (color?.a !== 1) return false;
  const background = backdrop(node);
  return isSaturated(color) || (background && contrast(color, background) >= MIN_FILL_CONTRAST);
}

export function ctaFight(context) {
  const { screen } = context;
  const buttons = context.nodes.filter(node => hasEmphasis(node, context)).sort((a, b) => a.box[1] - b.box[1]);
  const findings = [];
  let end = 0;
  for (const [start, first] of buttons.entries()) {
    const previousEnd = end;
    while (end < buttons.length && buttons[end].box[1] - first.box[1] < screen.height) end++;
    if (end === previousEnd || end - start <= MAX_PRIMARY_ACTIONS) continue;
    const group = buttons.slice(start, end);
    findings.push(screenFinding('cta-fight', context, {
      nodes: group,
      count: group.length,
      message: `${group.length} primary-emphasis buttons compete in one viewport`,
    }));
  }
  return findings;
}
