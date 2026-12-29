import { execFile } from 'node:child_process';
import { lstat, readdir, readFile, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { Language, Parser } from 'web-tree-sitter';
import { readMarkup, readScript } from './markup.js';
import { readNative } from './native.js';
import { readCss } from './styles.js';

const git = promisify(execFile);
const extensions = new Map([
  ['.css', 'css'], ['.html', 'html'], ['.vue', 'html'], ['.svelte', 'html'],
  ['.ts', 'typescript'], ['.tsx', 'tsx'], ['.js', 'javascript'], ['.jsx', 'javascript'],
]);
const walkExcludes = new Set(['node_modules', 'dist', 'build']);
const grammarFiles = {
  css: fileURLToPath(import.meta.resolve('tree-sitter-css/tree-sitter-css.wasm')),
  html: fileURLToPath(import.meta.resolve('tree-sitter-html/tree-sitter-html.wasm')),
  typescript: fileURLToPath(import.meta.resolve('tree-sitter-typescript/tree-sitter-typescript.wasm')),
  tsx: fileURLToPath(import.meta.resolve('tree-sitter-typescript/tree-sitter-tsx.wasm')),
  javascript: createRequire(import.meta.resolve('tree-sitter-typescript'))
    .resolve('tree-sitter-javascript/tree-sitter-javascript.wasm'),
};
let wasm;

async function walk(root, dir = '', result = []) {
  for (const entry of await readdir(join(root, dir), { withFileTypes: true })) {
    const file = dir ? `${dir}/${entry.name}` : entry.name;
    if (entry.isDirectory() && !entry.name.startsWith('.') && !walkExcludes.has(entry.name)) {
      await walk(root, file, result);
    } else if (entry.isFile() && extensions.has(extname(entry.name))) {
      result.push(file);
    }
  }
  return result;
}

async function sourceFiles(root) {
  if (!(await stat(root)).isDirectory()) throw new Error(`not a directory: ${root}`);
  try {
    const { stdout } = await git('git', ['ls-files', '-z', '-co', '--exclude-standard'], {
      cwd: root, env: { ...process.env, LC_ALL: 'C' }, maxBuffer: 32 * 1024 * 1024,
    });
    return [...new Set(stdout.split('\0'))].filter(file => extensions.has(extname(file)));
  } catch (error) {
    if (error.code !== 'ENOENT' && !error.stderr?.startsWith('fatal: not a git repository')) throw error;
    return walk(root);
  }
}

function locationIn(source, file) {
  const starts = [0];
  for (const match of source.matchAll(/\r\n|[\r\n]/g)) starts.push(match.index + match[0].length);
  return offset => {
    let line = 0;
    let end = starts.length;
    while (end - line > 1) {
      const mid = Math.floor((line + end) / 2);
      if (starts[mid] <= offset) line = mid;
      else end = mid;
    }
    return { file, line: line + 1, column: offset - starts[line] + 1 };
  };
}

export async function readSource(root) {
  root = resolve(root);
  const files = (await sourceFiles(root)).sort();
  const styles = [];
  const elements = [];
  const motions = [];
  const checkedFiles = [];
  const native = [];
  if (!files.length) return { styles, elements, motions, checkedFiles, native };
  wasm ??= Parser.init().then(async () => new Map(await Promise.all(
    Object.entries(grammarFiles).map(async ([name, path]) => [name, await Language.load(path)]),
  )));
  const grammars = await wasm;
  const parser = new Parser();
  function parse(language, source, visit) {
    parser.setLanguage(grammars.get(language));
    const tree = parser.parse(source);
    if (!tree) throw new Error(`could not parse ${language} source`);
    try {
      return visit(tree.rootNode);
    } finally {
      tree.delete();
    }
  }

  try {
    for (const file of files) {
      const path = join(root, file);
      let source;
      try {
        if (!(await lstat(path)).isFile()) continue;
        source = await readFile(path, 'utf8');
      } catch (error) {
        if (error.code === 'ENOENT') continue;
        throw error;
      }
      const ext = extname(file);
      const language = extensions.get(ext);
      const location = locationIn(source, file);
      const fileStyles = new Map();
      const context = {
        parse,
        style(offset, form, value, property) {
          fileStyles.set(offset, {
            ...location(offset), form, value, ...(property && { property }),
          });
        },
        motion(offset, selector, value) {
          motions.push({ ...location(offset), selector, value });
        },
        native(offset, property, value) {
          native.push({ ...location(offset), property, value });
        },
        element(offset, tag, className, text) {
          elements.push({
            ...location(offset), tag, ...(className && { class: className }), ...(text && { text }),
          });
        },
      };
      if (language === 'css') readCss(context, source, 0);
      else if (language === 'html') readMarkup(context, source, ext);
      else {
        readScript(context, language, source, 0);
        if (readNative(context, language, source)) context.native(0, 'toolkit', 'gpui');
      }
      checkedFiles.push(file);
      for (const [, style] of [...fileStyles].sort(([a], [b]) => a - b)) styles.push(style);
    }
  } finally {
    parser.delete();
  }
  native.sort((a, b) => files.indexOf(a.file) - files.indexOf(b.file) || a.line - b.line || a.column - b.column);
  return { styles, elements, motions, checkedFiles, native };
}
