import { ancestors, hasBorder, hasImage, isLink, listNote, screenFinding, viewportClass } from './shared.js';

// Mobile controls need a full tap target on each axis.
export const MIN_TAP_SIZE = 44;

const phrasing = new Set(['abbr', 'b', 'cite', 'code', 'em', 'i', 'mark', 'small', 'span', 'strong', 'sub', 'sup', 'u']);
const inline = node => node.display ? /^inline(?:[- ]|$)/.test(node.display) : phrasing.has(node.tag);
const bigEnough = ({ box: [, , width, height] }) => width >= MIN_TAP_SIZE && height >= MIN_TAP_SIZE;
const label = node => node.label || node.tag === 'label';

function inText(node, context) {
  if (node.display && !inline(node)) return false;
  for (let current = node, container = context.parent(current); container; current = container, container = context.parent(current)) {
    if (container.text || context.children.get(container)?.some(sibling =>
      sibling !== current && !sibling.interactive && inline(sibling) && sibling.text)) return true;
    if (!inline(container)) break;
  }
  return false;
}

export function affordanceLie(context) {
  const { nodes, parent, fill, screen } = context;
  const containsInteractive = new Set();
  for (const node of nodes.filter(node => node.interactive)) {
    for (const ancestor of ancestors(node, parent)) {
      if (containsInteractive.has(ancestor)) break;
      containsInteractive.add(ancestor);
    }
  }

  // A pointer cursor is inherited even when the ancestor itself is exempt.
  const cues = new Set(nodes.filter(node => node.cursor === 'pointer'
    || (node.hover && (fill(node)?.a || hasImage(node) || hasBorder(node)))));
  const findings = [...cues].filter(node => {
    if (node.interactive || node.disabled || label(node) || containsInteractive.has(node)) return false;
    return ![...ancestors(node, parent)].some(ancestor => cues.has(ancestor) || ancestor.interactive || label(ancestor));
  }).map(node => screenFinding('affordance-lie', context, {
    nodes: [node],
    scope: 'fake',
    message: 'A non-interactive element looks actionable',
  }));

  if (viewportClass(screen) === 'mobile') {
    const small = nodes.filter(node => node.interactive && !node.disabled && !bigEnough(node)
      && !(isLink(node) && inText(node, context))
      && ![...ancestors(node, parent)].some(ancestor => ancestor.tag === 'label' && bigEnough(ancestor)));
    if (small.length) {
      findings.push(screenFinding('affordance-lie', context, {
        nodes: small,
        scope: 'tap',
        keyedBy: [],
        count: small.length,
        message: `${small.length} mobile tap ${small.length === 1 ? 'target is' : 'targets are'} under ${MIN_TAP_SIZE}x${MIN_TAP_SIZE}px`,
        notes: [listNote('Target sizes include ', small.map(({ box: [, , width, height] }) => `${width}x${height}`))],
      }));
    }
  }
  return findings;
}
