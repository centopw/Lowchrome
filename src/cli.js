import { readFile, writeFile } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { applyAllow, parseAllow, serializeAllow } from "./allow.js";
import { renderJson, renderText } from "./format.js";
import { parseIr, serializeIr } from "./ir.js";
import { check, LINTS, unchecked } from "./lint/index.js";
import { sourceKey as encodeKeyPart, viewportClass } from "./lint/shared.js";
import { NATIVE_SCALES, nativeKey } from "./lint/token-leak.js";

const USAGE = `Usage: lowchrome [dir] [--url <url|file>]... [--storybook <url>] [--viewport WxH]...
                 [--image <window.png>]... [--image-scale <n>] [--area X,Y,W,H]
                 [--allow <path>] [--update-allow <path>] [--ignore <lint,...>]
                 [--write-ir <path> | --from-ir <path>] [--annotate <out.png>]
                 [--json] [-V] [-h]
`;
const DEFAULT_VIEWPORTS = ["1440x900", "390x844"];
const OPTIONS = {
  url: { type: "string", multiple: true },
  storybook: { type: "string" },
  viewport: { type: "string", multiple: true },
  image: { type: "string", multiple: true },
  "image-scale": { type: "string" },
  area: { type: "string" },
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

function parseScale(value) {
  const scale = Number(value);
  if (!(scale > 0 && scale <= 10)) throw new Error(`invalid image scale ${JSON.stringify(value)} (expected a number such as 2)`);
  return scale;
}

function parseArea(value) {
  const area = value.split(",").map(Number);
  if (area.length !== 4 || !area.every((part) => part >= 0) || !area[2] || !area[3]) {
    throw new Error(`invalid area ${JSON.stringify(value)} (expected X,Y,W,H in picture pixels)`);
  }
  return area;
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

function fixedInScope(fixed, files, { native = [], screens }) {
  if (!fixed.length) return fixed;
  const sourceEntries = new Set(files.flatMap((file) => [`token-leak ${encodeKeyPart(file)}`,
    `text-fit ${encodeKeyPart(file)}`, `transition-cover ${encodeKeyPart(file)}`]));
  if (native.length) for (const [property] of NATIVE_SCALES) sourceEntries.add(`token-leak ${nativeKey(property)}`);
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
      url: urls = [], storybook, viewport, image: images = [], "image-scale": imageScale, area, allow: allowPath, ignore,
      "from-ir": fromIr, "write-ir": writeIr, "update-allow": updateAllow,
      annotate: annotationPath, json,
    } = values;
    if (fromIr && writeIr) throw new Error("--from-ir and --write-ir are mutually exclusive");
    if (fromIr && (positionals.length || urls.length || images.length || storybook || viewport)) {
      throw new Error("--from-ir cannot be combined with source or viewport inputs");
    }
    if ((imageScale || area) && !images.length) throw new Error("--image-scale and --area require --image");
    const pictureOptions = {
      paths: images, scale: imageScale && parseScale(imageScale), area: area && parseArea(area),
    };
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
      checkedFiles = [...new Set([...ir.styles, ...ir.motions].map(({ file }) => file))];
    } else {
      const root = positionals[0] ?? ".";
      const pages = urls.map(pageUrl);
      const { readSource } = await import("./static/index.js");
      const { styles, elements, motions, checkedFiles: files, native } = await readSource(root);
      checkedFiles = files;
      ir = { version: 0, producer: "lowchrome", styles, motions, native, screens: [], nodes: [] };
      if (pages.length || storybook) {
        const { readScreens, storybookUrls } = await import("./runtime/index.js");
        if (storybook) {
          const stories = await storybookUrls(storybook);
          if (!stories.length) throw new Error(`Storybook at ${storybook} has no stories`);
          pages.push(...stories);
        }
        Object.assign(ir, await readScreens({ urls: pages, viewports, elements, root }));
      }
      if (images.length) {
        const { readPictures } = await import("./picture/index.js");
        const { screens, nodes } = await readPictures(pictureOptions);
        ir.screens.push(...screens);
        ir.nodes.push(...nodes);
      }
    }

    const diagnostics = check(ir).filter(({ lint }) => !ignored.has(lint));
    const { remaining, fixed } = applyAllow(diagnostics, allow);
    if (annotationPath) {
      if (!ir.screens.some(({ url, picture }) => url || picture)) throw new Error("--annotate requires a screen with a URL or a picture");
      const { annotate } = await import("./runtime/index.js");
      await annotate({ ir, diagnostics: remaining, path: annotationPath });
    }
    if (writeIr) await writeFile(writeIr, serializeIr(ir));
    if (updateAllow) await writeFile(updateAllow, serializeAllow(diagnostics));

    const sizes = new Set(ir.screens.filter(({ picture }) => !picture).map(({ width, height }) => `${width}x${height}`));
    const gaps = unchecked(ir);
    const render = json ? renderJson : renderText;
    process.stdout.write(render(remaining, {
      viewports: sizes.size,
      pictures: ir.screens.length && ir.screens.filter(({ picture }) => picture).length,
      unchecked: gaps,
      fixed: fixedInScope(fixed, checkedFiles, ir),
      allowPath,
      color: process.stdout.isTTY && !Object.hasOwn(process.env, "NO_COLOR"),
    }));
    if (remaining.length) return 1;
    // A native app nobody looked at has not passed.
    return ir.native?.length && !ir.screens.length ? 3 : 0;
  } catch (error) {
    const reason = error.message.split(/\r?\n/, 1)[0].trim();
    process.stderr.write(`lowchrome: ${reason}\n`);
    return 2;
  }
}
