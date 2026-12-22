import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { serializeIr } from "../src/ir.js";

const exec = promisify(execFile);
const bin = fileURLToPath(new URL("../bin/lowchrome.js", import.meta.url));

async function workspace(t) {
  const cwd = await mkdtemp(join(tmpdir(), "lowchrome-cli-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  return realpath(cwd);
}

async function run(cwd, code, ...args) {
  let result;
  try {
    result = { ...await exec(process.execPath, [bin, ...args], { cwd, timeout: 30_000 }), code: 0 };
  } catch (error) {
    result = error;
  }
  assert.equal(result.code, code, result.stderr || result.message);
  if (code === 2) {
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /^lowchrome: [^\r\n]+\n$/);
  } else {
    assert.equal(result.stderr, "");
  }
  return result;
}

test("real CLI accepts source input, updates and applies an allow file, and ignores lints", async (t) => {
  const cwd = await workspace(t);
  const { stdout: clean } = await run(cwd, 0);
  assert.equal(clean, "lowchrome: 0 errors (source only)\n");

  const css = join(cwd, "styles.css");
  await writeFile(css, "a { color: #123456; }\n");
  const { stdout: baseline } = await run(cwd, 1, ".", "--update-allow", "baseline", "--json");
  const [original] = JSON.parse(baseline).diagnostics;
  assert.equal(original.lint, "token-leak");
  assert.match(await readFile(join(cwd, "baseline"), "utf8"), /^token-leak /);

  await run(cwd, 0, "--allow", "baseline");
  await writeFile(css, "a { color: #123456; background: #fedcba; }\n");
  const { stdout: newResult } = await run(cwd, 1, "--allow", "baseline", "--json");
  const [grown] = JSON.parse(newResult).diagnostics;
  assert.equal(grown.key, original.key);
  assert.ok(grown.count > original.count);
  const { stdout: ignored } = await run(cwd, 0, "--ignore", "token-leak", "--allow", "baseline", "--json");
  assert.deepEqual(JSON.parse(ignored).fixed, []);

  await writeFile(css, "a { color: var(--foreground); }\n");
  const { stdout: fixed } = await run(cwd, 0, "--allow", "baseline", "--json");
  assert.deepEqual(JSON.parse(fixed).fixed, [`${original.lint} ${original.key}`]);
});

test("real CLI reports fixed entries only for checked files and screen viewports", async (t) => {
  const cwd = await workspace(t);
  const mobile = { id: "book-mobile", name: "/book?tab=recent", width: 390, height: 844 };
  const screens = [
    mobile,
    { ...mobile, id: "book-desktop", width: 1440, height: 900 },
    { ...mobile, id: "other-mobile", name: "/other" },
  ];
  const ir = { version: 0, producer: "lowchrome", screens, styles: [], nodes: [] };
  for (const { id } of screens) {
    ir.nodes.push({ screen: id, id: 1, tag: "h1", text: "✨ Settings", box: [0, 0, 100, 32] });
  }
  for (const file of ["clean styles.css", "build/skipped.css"]) {
    ir.styles.push({ file, line: 1, column: 12, form: "raw-color", value: "#123456" });
  }
  await writeFile(join(cwd, "before.jsonl"), serializeIr(ir));
  const { stdout: before } = await run(
    cwd, 1, "--from-ir", "before.jsonl", "--update-allow", "baseline", "--json",
  );
  const { diagnostics } = JSON.parse(before);
  assert.equal(diagnostics.length, 5);

  await writeFile(join(cwd, "clean styles.css"), "a { color: var(--foreground); }\n");
  await mkdir(join(cwd, "build"));
  await writeFile(join(cwd, "build", "skipped.css"), "a { color: var(--foreground); }\n");
  const { stdout: sourceOnly } = await run(cwd, 0, "--allow", "baseline", "--json");
  assert.deepEqual(JSON.parse(sourceOnly).fixed, ["token-leak clean%20styles.css"]);

  await writeFile(join(cwd, "after.jsonl"), serializeIr({ ...ir, screens: [mobile], styles: [], nodes: [] }));
  const { stdout: replay } = await run(cwd, 0, "--from-ir", "after.jsonl", "--allow", "baseline", "--json");
  const fixedScreen = diagnostics.find(({ nodes }) => nodes.some(({ screen }) => screen === mobile.id));
  assert.deepEqual(JSON.parse(replay).fixed, [`decor-slop ${fixedScreen.key}`]);
});

test("real CLI reports usage errors on one line and supports -h and -V", async (t) => {
  const cwd = await workspace(t);
  for (const [reason, ...args] of [
    [/unknown option/i, "--unknown"],
    [/unknown lint/, "--ignore", "does-not-exist"],
    [/invalid viewport/, "--viewport", "390x0"],
    [/mutually exclusive/, "--write-ir", "one", "--from-ir", "two"],
    [/--annotate requires a screen with a URL/, "--annotate", "marked.png"],
  ]) {
    const { stderr } = await run(cwd, 2, ...args);
    assert.match(stderr, reason);
  }
  assert.match((await run(cwd, 0, "-h")).stdout, /^Usage: lowchrome/);
  const { version } = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal((await run(cwd, 0, "-V")).stdout, `${version}\n`);
});

test("real CLI exits 2 when Storybook has only docs and no stories", async (t) => {
  const cwd = await workspace(t);
  const server = createServer((request, response) => {
    if (request.url !== "/book/index.json") return response.writeHead(404).end();
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ entries: { "intro--docs": { type: "docs" } } }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const url = `http://127.0.0.1:${server.address().port}/book`;
  const { stderr } = await run(cwd, 2, "--storybook", url);
  assert.match(stderr, /Storybook .* has no stories/);
});

test("real CLI captures both default viewports, annotates, and replays the same IR findings", async (t) => {
  const cwd = await workspace(t);
  const page = join("app", "demo page.html");
  const source = pathToFileURL(join(cwd, "app", "view.tsx")).href.replaceAll("&", "&amp;");
  await mkdir(join(cwd, "app"));
  await writeFile(join(cwd, page),
    `<!doctype html><meta charset=utf-8><h1 data-source="${source}:4:9">✨ Settings</h1>`);
  const { stdout: live } = await run(
    cwd, 1, "app", "--url", page, "--write-ir", "output.jsonl", "--annotate", "marked.png", "--json",
  );
  const result = JSON.parse(live);
  assert.equal(result.viewports, 2);
  const decor = result.diagnostics.filter(({ lint }) => lint === "decor-slop");
  assert.equal(decor.length, 2);
  for (const { locations } of decor) {
    assert.deepEqual(locations.map(({ file, line, column }) => ({ file, line, column })), [
      { file: "view.tsx", line: 4, column: 9 },
    ]);
  }
  assert.equal((await run(cwd, 1, "--from-ir", "output.jsonl", "--json")).stdout, live);

  const screenshots = (await readdir(cwd)).filter((path) => /^marked-\d+\.png$/.test(path));
  assert.equal(screenshots.length, 2);
  for (const path of screenshots) {
    const png = await readFile(join(cwd, path));
    assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  }
});

test("real CLI reports HTTP errors and unreachable URLs with exit 2", async (t) => {
  const cwd = await workspace(t);
  const server = createServer((_request, response) => {
    response.writeHead(404).end();
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const url = `http://127.0.0.1:${server.address().port}/missing`;
  try {
    const { stderr } = await run(cwd, 2, "--url", url, "--viewport", "390x844");
    assert.match(stderr, /404/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
  const { stderr } = await run(cwd, 2, "--url", url, "--viewport", "390x844");
  assert.match(stderr, /CONNECTION_REFUSED|failed to load|could not load/i);
});
