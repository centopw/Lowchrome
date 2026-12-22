import { parseColor, toHsl } from '../color.js';
import { isButton, isDialog, isHeading, isSaturated, screenFinding } from './shared.js';

// This much hue separation makes two saturated stops read as different colors.
export const MIN_GRADIENT_HUE_DISTANCE = 30;

const gradient = /^(?:repeating-)?(?:linear|radial|conic)-gradient\(([\s\S]*)\)$/i;
const leadingColor = /^(?:[a-z][\w-]*\([^()]*\)|#[\da-f]+|[a-z][\w-]*)/i;
const opensWithEmoji = /^\p{RGI_Emoji}/v;
const imageTags = new Set(['img', 'picture', 'svg', 'video', 'canvas']);

function splitLayers(css) {
  const parts = [];
  let depth = 0;
  let quote;
  let start = 0;
  for (let index = 0; index < css.length; index++) {
    const char = css[index];
    if (char === '\\') index++;
    else if (quote) {
      if (char === quote) quote = undefined;
    } else if (char === '"' || char === "'") quote = char;
    else if (char === '(') depth++;
    else if (char === ')') depth--;
    else if (char === ',' && !depth) {
      parts.push(css.slice(start, index).trim());
      start = index + 1;
    }
  }
  parts.push(css.slice(start).trim());
  return parts;
}

function vividGradient(image) {
  for (const layer of splitLayers(image)) {
    const body = gradient.exec(layer)?.[1];
    if (!body) continue;
    const hues = splitLayers(body).map(stop => parseColor(leadingColor.exec(stop)?.[0]))
      .filter(color => color?.a && isSaturated(color)).map(color => toHsl(color).h);
    for (const [index, hue] of hues.entries()) {
      if (hues.slice(index + 1).some(other => {
        const distance = Math.abs(hue - other);
        return Math.min(distance, 360 - distance) >= MIN_GRADIENT_HUE_DISTANCE;
      })) return true;
    }
  }
  return false;
}

function firstText(nodes, parent) {
  const text = new Map();
  const active = new Set(nodes);
  for (const node of nodes) {
    if (!node.text?.trim()) continue;
    for (let current = node; current && active.has(current) && !text.has(current); current = parent(current)) {
      text.set(current, node.text.trimStart());
    }
  }
  return text;
}

export function decorSlop(context) {
  const { nodes, parent } = context;
  const text = firstText(nodes, parent);
  const findings = [];
  for (const node of nodes) {
    const flag = (scope, message) => findings.push(screenFinding('decor-slop', context, {
      nodes: [node], scope, message,
    }));
    const blur = [...(node.backdropFilter ?? '').matchAll(/\bblur\(\s*(\d*\.?\d+)px\s*\)/g)]
      .some(([, amount]) => Number(amount) > 0);
    if (blur && node.position !== 'fixed' && node.position !== 'sticky' && !isDialog(node)) {
      flag('blur', 'Backdrop blur decorates an in-flow element');
    }
    if (node.backgroundImage && text.has(node) && !imageTags.has(node.tag)
        && node.role !== 'img' && vividGradient(node.backgroundImage)) {
      flag('gradient', 'A gradient behind text uses distinct saturated stops');
    }
    // shortcut: unnamed mixed-content list items lack text order, use ordered text when the IR supplies it.
    if ((isHeading(node) || isButton(node) || node.tag === 'li' || node.role === 'listitem')
        && opensWithEmoji.test((node.name || text.get(node) || '').trimStart())) {
      flag('emoji', 'An emoji opens a heading, list item or button');
    }
  }
  return findings;
}
