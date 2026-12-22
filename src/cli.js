import { readFile, writeFile } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { applyAllow, parseAllow, serializeAllow } from "./allow.js";
import { renderJson, renderText } from "./format.js";
import { parseIr, serializeIr } from "./ir.js";
import { check, LINTS } from "./lint/index.js";
import { sourceKey as encodeKeyPart, viewportClass } from "./lint/shared.js";

const USAGE = `Usage: lowchrome [dir] [--url <url|file>]... [--storybook <url>] [--viewport WxH]...
                 [--allow <path>] [--update-allow <path>] [--ignore <lint,...>]
                 [--write-ir <path> | --from-ir <path>] [--annotate <out.png>]
                 [--json] [-V] [-h]
`;
const DEFAULT_VIEWPORTS = ["1440x900", "390x844"];
const OPTIONS = {
  url: { type: "string", multiple: true },
  storybook: { type: "string" },
  viewport: { type: "string", multiple: true },
  allow: { type: "string" },
  "update-allow": { type: "string" },
  ignore: { type: "string" },
  "write-ir": { type: "string" },
  "from-ir": { type: "string" },
  annotate: { type: "string" },
  json: { type: "boolean" },
  version: { type: "boolean", short: "V" },
  help: { type: "boolean", short: "h" },
};

function parseViewport(value) {
  const match = /^(\d+)x(\d+)$/.exec(value);
  const width = Number(match?.[1]);
  const height = Number(match?.[2]);
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) {
    throw new Error(`invalid viewport ${JSON.stringify(value)} (expected WxH)`);
  }
  return { width, height };
}

function pageUrl(value) {
  if (isAbsolute(value) || !/^[a-z][a-z\d+.-]*:/i.test(value)) {
    return pathToFileURL(value).href;
  }
  const url = new URL(value);
  if (!["http:", "https:", "file:"].includes(url.protocol)) {
    throw new Error(`unsupported URL protocol ${url.protocol}`);
  }
  return url.href;
}

function fixedInScope(fixed, files, screens) {
  if (!fixed.length) return fixed;
  const sourceEntries = new Set(files.map((file) => `token-leak ${encodeKeyPart(file)}`));
  const screenScopes = new Set(screens.map((screen) => `${encodeKeyPart(screen.name)}:${viewportClass(screen)}`));
  return fixed.filter((entry) => {
    if (sourceEntries.has(entry)) return true;
    const separator = entry.indexOf(" ");
    const lint = entry.slice(0, separator);
    const [name, viewport, scope] = entry.slice(separator + 1).split(":", 3);
    return scope !== undefined && LINTS.includes(lint) && screenScopes.has(`${name}:${viewport}`);
  });
}

export async function main(argv) {
  try {
    const { values, positionals } = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true });
    if (values.help) {
      process.stdout.write(USAGE);
      return 0;
    }
    if (values.version) {
      const { version } = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
      process.stdout.write(`${version}\n`);
      return 0;
    }
    if (positionals.length > 1) throw new Error("expected at most one source directory");
    for (const [option, value] of Object.entries(values)) {
      if (value === "" || (Array.isArray(value) && value.includes(""))) {
        throw new Error(`--${option} requires a nonempty value`);
      }
    }

    const {
      url: urls = [], storybook, viewport, allow: allowPath, ignore,
      "from-ir": fromIr, "write-ir": writeIr, "update-allow": updateAllow,
      annotate: annotationPath, json,
    } = values;
    if (fromIr && writeIr) throw new Error("--from-ir and --write-ir are mutually exclusive");
    if (fromIr && (positionals.length || urls.length || storybook || viewport)) {
      throw new Error("--from-ir cannot be combined with source or viewport inputs");
    }
    const ignored = new Set(ignore?.split(",").map((lint) => lint.trim()));
    for (const lint of ignored) {
      if (!LINTS.includes(lint)) throw new Error(`unknown lint ${JSON.stringify(lint)}`);
    }
    const viewports = (viewport ?? DEFAULT_VIEWPORTS).map(parseViewport);
    let allow = new Map();
    if (allowPath) {
      const text = await readFile(allowPath, "utf8");
      try {
        allow = parseAllow(text);
      } catch (error) {
        throw new Error(`${allowPath}: ${error.message}`);
      }
      for (const id of allow.keys()) {
        if (ignored.has(id.split(" ", 1)[0])) allow.delete(id);
      }
    }

    let ir;
    let checkedFiles;
    if (fromIr) {
      ir = parseIr(await readFile(fromIr, "utf8"));
      checkedFiles = ir.styles.map(({ file }) => file);
    } else {
      const root = positionals[0] ?? ".";
      const pages = urls.map(pageUrl);
      const { readSource } = await import("./static/index.js");
      const { styles, elements, checkedFiles: files } = await readSource(root);
      checkedFiles = files;
      ir = { version: 0, producer: "lowchrome", styles, screens: [], nodes: [] };
      if (pages.length || storybook) {
        const { readScreens, storybookUrls } = await import("./runtime/index.js");
        if (storybook) {
          const stories = await storybookUrls(storybook);
          if (!stories.length) throw new Error(`Storybook at ${storybook} has no stories`);
          pages.push(...stories);
        }
        Object.assign(ir, await readScreens({ urls: pages, viewports, elements, root }));
      }
    }

    const diagnostics = check(ir).filter(({ lint }) => !ignored.has(lint));
    const { remaining, fixed } = applyAllow(diagnostics, allow);
    if (annotationPath) {
      if (!ir.screens.some(({ url }) => url)) throw new Error("--annotate requires a screen with a URL");
      const { annotate } = await import("./runtime/index.js");
      await annotate({ ir, diagnostics: remaining, path: annotationPath });
    }
    if (writeIr) await writeFile(writeIr, serializeIr(ir));
    if (updateAllow) await writeFile(updateAllow, serializeAllow(diagnostics));

    const sizes = new Set(ir.screens.map(({ width, height }) => `${width}x${height}`));
    const render = json ? renderJson : renderText;
    process.stdout.write(render(remaining, {
      viewports: sizes.size,
      fixed: fixedInScope(fixed, checkedFiles, ir.screens),
      allowPath,
      color: process.stdout.isTTY && !Object.hasOwn(process.env, "NO_COLOR"),
    }));
    return remaining.length ? 1 : 0;
  } catch (error) {
    const reason = error.message.split(/\r?\n/, 1)[0].trim();
    process.stderr.write(`lowchrome: ${reason}\n`);
    return 2;
  }
}
