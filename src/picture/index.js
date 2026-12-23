import { execFile } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { screenId } from '../ir.js';

const run = promisify(execFile);
const script = fileURLToPath(new URL('./read-text.js', import.meta.url));

// Vision reports three levels: 0.3, 0.5 and 1. At the lowest the words are often wrong.
export const MIN_CONFIDENCE = 0.5;

async function readText(path) {
  if (process.platform !== 'darwin') throw new Error('--image needs macOS, whose text recognition reads the picture');
  if (!(await stat(path)).isFile()) throw new Error(`${path}: not a file`);
  const { stdout } = await run('osascript', ['-l', 'JavaScript', script, path], { maxBuffer: 1 << 26, timeout: 60_000 });
  const result = JSON.parse(stdout);
  if (result.error) throw new Error(`${path}: ${result.error}`);
  return result;
}

// Boxes come out in points (picture pixels divided by the scale), relative to the whole picture.
export function pictureFacts({ path, id, name, scale, area, read }) {
  const factor = scale ?? (/@([23])x\.\w+$/.exec(path)?.[1] ?? read.density);
  const inside = ([x, y, width, height]) => {
    if (!area) return true;
    const [left, top, across, down] = area;
    const middle = [x + width / 2, y + height / 2];
    return middle[0] >= left && middle[0] <= left + across && middle[1] >= top && middle[1] <= top + down;
  };
  const size = value => Math.round(value / factor * 100) / 100;
  const nodes = read.lines
    .filter(({ confidence, box }) => confidence >= MIN_CONFIDENCE && inside(box))
    .map(({ text, box }, index) => ({
      screen: id, id: index + 1, tag: 'text', name: text.slice(0, 80), text, box: box.map(size),
    }));
  if (!nodes.length) throw new Error(`${path}: no readable text${area ? ' in that area' : ''}, so nothing was checked`);
  return { screen: { id, name, picture: resolve(path), width: size(read.width), height: size(read.height) }, nodes };
}

export async function readPictures({ paths, scale, area }) {
  const reads = await Promise.all(paths.map(readText));
  const names = new Map();
  const facts = paths.map((path, index) => {
    const name = basename(path);
    return pictureFacts({ path, name, id: screenId(names, name), scale, area, read: reads[index] });
  });
  return { screens: facts.map(({ screen }) => screen), nodes: facts.flatMap(({ nodes }) => nodes) };
}
