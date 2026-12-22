import { affordanceLie } from './affordance-lie.js';
import { alignmentDrift } from './alignment-drift.js';
import { cardCeption } from './card-ception.js';
import { chromeBloat } from './chrome-bloat.js';
import { ctaFight } from './cta-fight.js';
import { decorSlop } from './decor-slop.js';
import { hierarchyFlat } from './hierarchy-flat.js';
import { MAX_NOTE_ITEMS, screenContext } from './shared.js';
import { screenTokenLeak, sourceTokenLeak } from './token-leak.js';

const rules = [
  ['card-ception', cardCeption,
    'Which one of these groups needs a box? Keep that one, flatten the rest, and separate them with spacing, alignment and type.'],
  ['token-leak', screenTokenLeak,
    "Which token should this be? Move it to the design system's scale once, then use the token everywhere, not only here."],
  ['cta-fight', ctaFight,
    'What is the one thing to do on this screen? Keep that filled; make the others outline, ghost or links.'],
  ['alignment-drift', alignmentDrift,
    'Which parent owns this edge? Fix its grid, gap or padding; do not nudge the child.'],
  ['hierarchy-flat', hierarchyFlat,
    'What should be read first, second, third? Give each level its own size and save bold for what must stand out.'],
  ['chrome-bloat', chromeBloat,
    'What did the user come here to see? Give it the space: cut or merge bars, panels and padding.'],
  ['affordance-lie', affordanceLie,
    'Does it act? Then make it a real button or link, big enough to tap. If not, stop it looking like one.'],
  ['decor-slop', decorSlop,
    'What does this decoration tell the user? If nothing, remove it; if something, say it with words, an icon or a token.'],
];

export const LINTS = Object.freeze(rules.map(([name]) => name));

function mergeFindings(findings, help) {
  const byKey = new Map();
  for (const finding of findings) {
    const { key, lint, message, count, locations, notes, nodes } = finding;
    if (!byKey.has(key)) {
      byKey.set(key, {
        lint, key, message, count,
        locations: new Map(), notes: new Set(), nodes: new Map(),
      });
    }
    const group = byKey.get(key);
    if (count > group.count) {
      group.count = count;
      group.message = message;
    }
    for (const location of locations) group.locations.set(JSON.stringify(location), location);
    for (const note of notes) group.notes.add(note);
    for (const node of nodes) group.nodes.set(JSON.stringify([node.screen, node.id]), node);
  }

  return [...byKey.values()].sort((a, b) => a.key < b.key ? -1 : Number(a.key > b.key)).map(group => {
    const notes = [...group.notes].slice(0, MAX_NOTE_ITEMS);
    if (group.notes.size > MAX_NOTE_ITEMS) notes.push(`and ${group.notes.size - MAX_NOTE_ITEMS} more`);
    const { lint, key, message, count } = group;
    return {
      lint, key, message, ...(count === undefined ? {} : { count }),
      locations: [...group.locations.values()], notes, help, nodes: [...group.nodes.values()],
    };
  });
}

export function check({ styles, screens, nodes }) {
  const byScreen = new Map(screens.map(screen => [screen.id, []]));
  for (const node of nodes) byScreen.get(node.screen).push(node);
  const contexts = screens.map(screen => screenContext(screen, byScreen.get(screen.id)));
  return rules.flatMap(([name, rule, help]) => {
    const findings = contexts.flatMap(rule);
    if (name === 'token-leak') findings.push(...sourceTokenLeak(styles));
    return mergeFindings(findings, help);
  });
}
