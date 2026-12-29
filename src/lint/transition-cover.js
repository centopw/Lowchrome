import { listNote, sourceFindings } from './shared.js';

// A view transition paints a named element as its own layer above the root snapshot. Naming a generated ::before or
// ::after box moves that box and leaves the label behind in the snapshot, so the box covers the text it belongs to.
const generatedBox = /::?(?:before|after)(?![\w-])/i;
// These values name nothing, so nothing moves.
const unnamed = /^(?:none|auto|match-element)$/i;

export function sourceTransitionCover(motions) {
  const covered = motions.filter(({ selector, value }) => (
    !unnamed.test(value) && selector.split(',').some(part => generatedBox.test(part))
  ));
  return sourceFindings('transition-cover', covered,
    count => `${count} named ::before or ::after ${count === 1 ? 'box paints over its text' : 'boxes paint over their text'}`,
    () => 'Name the element that holds the text, then hide the old copy: ::view-transition-old(name) { display: none; }');
}
