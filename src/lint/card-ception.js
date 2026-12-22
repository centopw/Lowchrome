import { ancestors, describe, listNote, screenFinding } from './shared.js';

// Two nested boxes can communicate grouping without burying the content.
export const MAX_SURFACE_DEPTH = 2;

export function cardCeption(context) {
  const { nodes, parent, surface } = context;
  const cards = nodes.filter(surface);
  const activeCards = new Set(cards);
  const outerSurface = new Map();
  for (const node of cards) {
    for (const ancestor of ancestors(node, parent)) {
      if (activeCards.has(ancestor)) {
        outerSurface.set(node, ancestor);
        break;
      }
    }
  }

  const hasNestedSurface = new Set(outerSurface.values());
  const findings = [];
  for (const leaf of cards) {
    if (hasNestedSurface.has(leaf)) continue;
    const chain = [];
    for (let node = leaf; node; node = outerSurface.get(node)) chain.push(node);
    if (chain.length <= MAX_SURFACE_DEPTH) continue;
    chain.reverse();
    const depths = chain.map((node, index) => `depth ${index + 1} ${describe(node)} ${node.box[2]}x${node.box[3]}`);
    findings.push(screenFinding('card-ception', context, {
      nodes: chain,
      count: chain.length,
      message: `${chain.length} nested surfaces (max ${MAX_SURFACE_DEPTH})`,
      notes: [listNote('', depths)],
      keyedBy: [leaf],
    }));
  }
  return findings;
}
