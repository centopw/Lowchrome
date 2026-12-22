import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const exec = promisify(execFile);
const cwd = fileURLToPath(new URL("../", import.meta.url));

async function lintExample(name, expectedExit) {
  const args = ["bin/lowchrome.js", "examples", "--url", `examples/${name}.html`, "--json"];
  const result = await exec(process.execPath, args, { cwd, timeout: 60_000 }).catch(error => error);
  assert.equal(result.code ?? 0, expectedExit, result.stderr || result.message);
  assert.equal(result.stderr, "");
  const { diagnostics, viewports } = JSON.parse(result.stdout);
  assert.equal(viewports, 2);
  return [...new Set(diagnostics.map(({ lint }) => lint))].sort();
}

test("the dashboard examples demonstrate all eight lints and a clean redesign", async () => {
  const [sloppy, improved] = await Promise.all([
    lintExample("sloppy", 1),
    lintExample("improved", 0),
  ]);
  assert.deepEqual(sloppy, [
    "affordance-lie",
    "alignment-drift",
    "card-ception",
    "chrome-bloat",
    "cta-fight",
    "decor-slop",
    "hierarchy-flat",
    "token-leak",
  ]);
  assert.deepEqual(improved, []);
});
