import { ALIGN_TOLERANCE, MAX_DRIFT } from './alignment-drift.js';
import { listNote, screenFinding } from './shared.js';

// These rules read text lines found in a picture. Every box is an estimate, so each
// rule asks for more evidence than its rendered counterpart and reports once per picture.
export const ESTIMATED = 'Estimated from a picture';
// Letter shapes move an edge by about a point.
export const PICTURE_MIN_DRIFT = 2;
// Measured on a 1470 point window: recognition rounds positions to steps of 1/688 of the width.
export const POSITION_STEPS = 688;
// Three lines on one edge show that the edge is meant.
export const MIN_EDGE_LINES = 3;
// Boxes of normally spaced lines do not meet; a tight pair may touch by a tenth.
// Recognition skips text that overlaps by about half, so this only sees the milder cases.
export const MIN_OVERLAP = 0.2;
// Short repeats such as "In progress" are normal in a status column.
export const MIN_REPEATS = 3;
export const MIN_REPEAT_LENGTH = 12;
// Lines further apart than this many line heights belong to different groups.
export const MAX_LINE_GAP = 4;

const RAW = [
  /^\s*#{1,6}\s+\S|\s#{2,6}\s+\S/, // Markdown heading
  /\*\*[^*\s][^*]*\*\*/, // Markdown bold
  /```/, // Markdown code fence
  /\[[^\]]+\]\((?:https?:|\/|\.)[^)]*\)/, // Markdown link
  /^\s*\$(?:\s+[a-z./~]|cd\b)/, // shell prompt; recognition may drop the space
  /\s&&\s/, // chained commands
  /\bcd\s+[~/]/, // change directory
  /\s--[a-z][\w-]+/, // command flag
  /^\s*\[(?:py|js|ts|sh|bash|json|python|shell)\]/i, // language tag
  /(?:^|[\s:])\/(?:[\w.@-]+\/){2,}[\w.@-]*/, // absolute path
];

// The smallest offset that cannot be a rounding step: one and a half of them.
const minDrift = ({ width }) => Math.max(PICTURE_MIN_DRIFT, 1.5 * width / POSITION_STEPS);
const end = (node, axis) => node.box[axis] + node.box[axis + 2];
const shared = (a, b, axis) => Math.min(end(a, axis), end(b, axis)) - Math.max(a.box[axis], b.box[axis]);

// Lines under each other in reading order. A line joins the group whose last line is
// closest above it and starts near the same place.
function columns(nodes, tolerance) {
  const groups = [];
  for (const node of [...nodes].sort((a, b) => a.box[1] - b.box[1])) {
    const group = groups.filter(lines => {
      const last = lines.at(-1);
      const gap = node.box[1] - end(last, 1);
      return Math.abs(last.box[0] - node.box[0]) <= tolerance && gap <= MAX_LINE_GAP * node.box[3]
        && shared(last, node, 1) < MIN_OVERLAP * node.box[3];
    }).sort((a, b) => b.at(-1).box[1] - a.at(-1).box[1])[0];
    if (group) group.push(node);
    else groups.push([node]);
  }
  return groups;
}

const finding = (lint, context, scope, nodes, message, note) => nodes.length ? [screenFinding(lint, context, {
  scope, nodes, count: nodes.length, message, keyedBy: [], notes: [ESTIMATED, note],
})] : [];

export function pictureRawText(context) {
  const raw = context.nodes.filter(({ text }) => RAW.some(pattern => pattern.test(text)));
  const repeated = columns(context.nodes, minDrift(context.screen)).flatMap(lines => {
    const runs = [];
    for (const line of lines) {
      const text = line.text.trim();
      if (runs.at(-1)?.[0].text.trim() === text) runs.at(-1).push(line);
      else runs.push([line]);
    }
    return runs.filter(run => run.length >= MIN_REPEATS && run[0].text.trim().length >= MIN_REPEAT_LENGTH);
  });
  return [
    ...finding('raw-text', context, 'code', raw,
      `${raw.length} ${raw.length === 1 ? 'line shows' : 'lines show'} code, paths or Markdown marks as interface text`,
      'Fine in a terminal, editor or log; use --area to check only the interface around it'),
    ...finding('raw-text', context, 'repeats', repeated.flat(),
      `${repeated.flat().length} lines repeat the text of their neighbours`,
      listNote('Repeated: ', repeated.map(run => `${JSON.stringify(run[0].text)} x${run.length}`))),
  ];
}

export function pictureTextFit(context) {
  const lines = [...context.nodes].sort((a, b) => a.box[1] - b.box[1]);
  const hit = new Set();
  for (const [index, first] of lines.entries()) {
    for (const second of lines.slice(index + 1)) {
      if (second.box[1] >= end(first, 1)) break;
      const short = Math.min(first.box[3], second.box[3]);
      const narrow = Math.min(first.box[2], second.box[2]);
      if (shared(first, second, 1) >= MIN_OVERLAP * short && shared(first, second, 0) >= MIN_OVERLAP * narrow) {
        hit.add(first).add(second);
      }
    }
  }
  return finding('text-fit', context, 'overlap', [...hit], `${hit.size} lines of text overlap`,
    'Text usually overlaps when it is taller than its fixed-height row');
}

export function pictureDrift(context) {
  const stray = new Set();
  const least = minDrift(context.screen);
  // Skip lines that open with a symbol: an icon read as text moves the edge.
  const words = context.nodes.filter(({ text }) => /^[\p{L}\p{N}]{2}/u.test(text));
  for (const lines of columns(words, MAX_DRIFT)) {
    const edges = lines.map(line => [line, lines.filter(other =>
      Math.abs(other.box[0] - line.box[0]) <= 2 * ALIGN_TOLERANCE).length]);
    const [anchor, support] = edges.reduce((best, edge) => edge[1] > best[1] ? edge : best);
    // An indented group is a second edge on purpose. A lone line is not.
    if (support < MIN_EDGE_LINES) continue;
    for (const [line, near] of edges) {
      if (near === 1 && Math.abs(line.box[0] - anchor.box[0]) >= least) stray.add(line);
    }
  }
  return finding('alignment-drift', context, 'edge', [...stray],
    `${stray.size} ${stray.size === 1 ? 'line sits' : 'lines sit'} ${Number(least.toFixed(1))} to ${MAX_DRIFT} points off the left edge its neighbours share`,
    'Pass --image-scale 2 for a Retina picture, or the distances count double');
}
