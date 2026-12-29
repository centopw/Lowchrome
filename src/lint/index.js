import { affordanceLie } from './affordance-lie.js';
import { alignmentDrift } from './alignment-drift.js';
import { cardCeption } from './card-ception.js';
import { chromeBloat } from './chrome-bloat.js';
import { ctaFight } from './cta-fight.js';
import { decorSlop } from './decor-slop.js';
import { hierarchyFlat } from './hierarchy-flat.js';
import { pictureDrift, pictureRawText, pictureTextFit } from './picture.js';
import { MAX_NOTE_ITEMS, screenContext } from './shared.js';
import { sourceTextFit } from './text-fit.js';
import { textContrast } from './text-contrast.js';
import { sourceTransitionCover } from './transition-cover.js';
import { nativeTokenLeak, screenTokenLeak, sourceTokenLeak } from './token-leak.js';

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
  ['text-contrast', textContrast,
    'Is this text meant to be read? If yes, raise the colour to the floor or make the text larger and bolder; if not, remove it.'],
  ['transition-cover', null,
    'Name the element that holds the text, then hide the old copy with ::view-transition-old(name) { display: none; }.'],
  ['raw-text', null,
    'What does the reader need to know here? Say that in plain words; keep commands, paths and marks for a detail view.'],
  ['text-fit', null,
    'What happens to the longest text? Let the row grow, or keep the text on one line and cut it with an ellipsis.'],
];

// A picture holds only text lines, so just these rules can read it.
const pictureRules = {
  'alignment-drift': pictureDrift, 'raw-text': pictureRawText, 'text-fit': pictureTextFit,
};
const sourceRules = {
  'token-leak': ({ styles, native }) => [...sourceTokenLeak(styles), ...nativeTokenLeak(native)],
  'text-fit': ({ native }) => sourceTextFit(native),
  'transition-cover': ({ motions }) => sourceTransitionCover(motions),
};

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

export function check({ styles, native = [], motions = [], screens, nodes }) {
  const byScreen = new Map(screens.map(screen => [screen.id, []]));
  for (const node of nodes) byScreen.get(node.screen).push(node);
  const contexts = screens.map(screen => screenContext(screen, byScreen.get(screen.id)));
  const rendered = contexts.filter(({ screen }) => !screen.picture);
  const pictures = contexts.filter(({ screen }) => screen.picture);
  return rules.flatMap(([name, rule, help]) => mergeFindings([
    ...(rule ? rendered.flatMap(rule) : []),
    ...(pictureRules[name] ? pictures.flatMap(pictureRules[name]) : []),
    ...(sourceRules[name]?.({ styles, native, motions }) ?? []),
  ], help));
}

// What a run could not see. A clean result says nothing about these.
export function unchecked({ native = [], screens }) {
  const gaps = [];
  if (native.length && !screens.length) {
    gaps.push('how the native app looks: only its source was read; pass --image <window.png>');
  }
  if (screens.some(({ picture }) => picture)) {
    gaps.push('in pictures: nested boxes, competing buttons, colours, text sizes, click targets, centred lists, and text too overlapped to read; look at the picture yourself');
  }
  if (screens.some(({ picture }) => !picture)) {
    gaps.push('text contrast over images, gradients and blend modes: the capture leaves those backdrops unmeasured');
  }
  return gaps;
}
