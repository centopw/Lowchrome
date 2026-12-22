import { isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const collapse = text => text.trim().replace(/\s+/gu, ' ');
const key = (tag, classes) => JSON.stringify([tag.toLowerCase(), classes ?? '']);

export function sourceIndex(elements) {
  const index = new Map();
  for (const element of elements) {
    const signature = key(element.tag, element.class);
    if (!index.has(signature)) index.set(signature, []);
    index.get(signature).push(element);
  }
  return index;
}

function location(file, line, column, root) {
  if (typeof file !== 'string' || !file || !Number.isSafeInteger(line) || line < 1 ||
      !Number.isSafeInteger(column) || column < 1) return;
  if (file.startsWith('file:')) {
    try {
      file = fileURLToPath(file);
    } catch {
      return;
    }
  }
  const path = relative(root, resolve(root, file));
  if (path && path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path)) {
    return { file: path.split(sep).join('/'), line, column };
  }
}

export function findSource(node, hints, index, root) {
  const explicit = hints.attribute?.match(/^(.+):(\d+):(\d+)$/u);
  if (explicit) {
    const source = location(explicit[1], Number(explicit[2]), Number(explicit[3]), root);
    if (source) return source;
  }
  if (hints.svelte) {
    const { file, line, column, char } = hints.svelte;
    if (Number.isSafeInteger(line) && Number.isSafeInteger(column) && column >= 0) {
      // Svelte 4 supplies a character offset and uses zero-based lines. Svelte 5 omits it.
      const source = location(file, Number.isSafeInteger(char) ? line + 1 : line, column + 1, root);
      if (source) return source;
    }
  }
  if (hints.react) {
    const { fileName, lineNumber, columnNumber } = hints.react;
    const source = location(fileName, lineNumber, columnNumber, root);
    if (source) return source;
  }
  const candidates = index.get(key(node.tag, node.class)) ?? [];
  const matches = candidates.filter(candidate => candidate.text &&
    collapse(candidate.text) === node.text);
  const unique = matches.length ? matches : candidates.filter(candidate => !candidate.text);
  if (unique.length === 1) {
    const { file, line, column } = unique[0];
    return location(file, line, column, root);
  }
}
