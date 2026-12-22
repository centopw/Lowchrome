import assert from "node:assert/strict";
import { test } from "node:test";
import { applyAllow, parseAllow, serializeAllow } from "../src/allow.js";
import { renderJson, renderText } from "../src/format.js";

const cta = {
  lint: "cta-fight",
  key: "/dashboard:desktop:main>button",
  count: 3,
  message: "3 primary-emphasis buttons compete in one viewport",
  locations: [
    { file: "src/Header.tsx", line: 42, column: 9, label: '"Upgrade now"' },
    { screen: '/dashboard (1440x900) <button class="primary">' },
  ],
  notes: ["/dashboard at 1440x900"],
  help: "What is the one thing to do on this screen?",
  nodes: [{ screen: "/dashboard@1440x900", id: 7 }],
};
const decor = { ...cta, lint: "decor-slop", key: "dashboard:header", count: undefined };

test("text formats source lines, fallback screen locations, and summaries", () => {
  assert.equal(renderText([cta], { viewports: 2 }), `error[cta-fight]: 3 primary-emphasis buttons compete in one viewport
  --> src/Header.tsx:42:9 ("Upgrade now")
  --> /dashboard (1440x900) <button class="primary">
  = note: /dashboard at 1440x900
  = help: What is the one thing to do on this screen?

lowchrome: 1 error across 2 viewports
`);
  assert.equal(renderText([], { fixed: ["decor-slop dashboard:header"], allowPath: "baseline" }),
    "lowchrome: 0 errors (source only)\n  = fixed in baseline: decor-slop dashboard:header\n");
  assert.match(renderText([cta], { color: true }), /^\x1b\[1;31merror\[cta-fight\]\x1b\[0m:/);
});

test("JSON preserves complete diagnostics and reports fixed entries", () => {
  assert.deepEqual(JSON.parse(renderJson([cta], {
    viewports: 2,
    fixed: ["decor-slop dashboard:header"],
    allowPath: "baseline",
    color: true,
  })), {
    diagnostics: [cta],
    viewports: 2,
    fixed: ["decor-slop dashboard:header"],
    allowPath: "baseline",
  });
});

test("allow lines sort and round-trip with optional counts", () => {
  const expected = "cta-fight /dashboard:desktop:main>button #3\ndecor-slop dashboard:header\n";
  assert.equal(serializeAllow([decor, cta]), expected);
  assert.deepEqual([...parseAllow(expected.replaceAll("\n", "\r\n"))], [
    ["cta-fight /dashboard:desktop:main>button", 3],
    ["decor-slop dashboard:header", undefined],
  ]);
  assert.equal(serializeAllow([]), "");
  assert.throws(() => parseAllow("\ndecor-slop\n"), /line 2: expected a lint and key/);
  assert.throws(() => parseAllow("decor-slop head\ndecor-slop head\n"), /line 2: duplicate/);
  assert.throws(() => parseAllow("cta-fight head #9007199254740993\n"), /line 1: invalid allow count/);
});

test("allow suppresses unchanged or smaller findings and reports absent entries", () => {
  const allow = parseAllow(serializeAllow([cta, decor]));
  assert.deepEqual(applyAllow([cta, decor], allow), { remaining: [], fixed: [] });
  assert.deepEqual(applyAllow([{ ...cta, count: 2 }], allow), {
    remaining: [],
    fixed: ["decor-slop dashboard:header"],
  });
  const grown = { ...cta, count: 4 };
  const newFinding = { ...decor, key: "other:header" };
  assert.deepEqual(applyAllow([grown, decor, newFinding], allow), {
    remaining: [grown, newFinding],
    fixed: [],
  });
});
