export function parseAllow(text) {
  const allow = new Map();
  for (const [index, rawLine] of text.split("\n").entries()) {
    const line = rawLine.trim();
    if (!line) continue;
    const entry = /^(\S+)\s+(.+?)(?: #([0-9]+))?$/.exec(line);
    if (!entry) throw new Error(`line ${index + 1}: expected a lint and key`);
    const [, lint, key, baseline] = entry;
    const id = `${lint} ${key}`;
    const count = baseline === undefined ? undefined : Number(baseline);
    if (count !== undefined && !Number.isSafeInteger(count)) {
      throw new Error(`line ${index + 1}: invalid allow count`);
    }
    if (allow.has(id)) throw new Error(`line ${index + 1}: duplicate allow entry ${id}`);
    allow.set(id, count);
  }
  return allow;
}

export function serializeAllow(diagnostics) {
  const lines = diagnostics.map(({ lint, key, count }) => {
    const id = `${lint} ${key}`;
    return count === undefined ? id : `${id} #${count}`;
  });
  return lines.length ? `${lines.sort().join("\n")}\n` : "";
}

export function applyAllow(diagnostics, allow) {
  const seen = new Set();
  const remaining = diagnostics.filter(({ lint, key, count }) => {
    const id = `${lint} ${key}`;
    seen.add(id);
    if (!allow.has(id)) return true;
    const baseline = allow.get(id);
    if (baseline === undefined || count === undefined) return baseline !== count;
    return count > baseline;
  });
  const fixed = [...allow.keys()].filter((id) => !seen.has(id)).sort();
  return { remaining, fixed };
}
