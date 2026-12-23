export function renderText(diagnostics, { viewports = 0, pictures = 0, unchecked = [], fixed = [], allowPath, color = false } = {}) {
  const findings = diagnostics.map(({ lint, message, locations, notes, help }) => {
    const severity = `error[${lint}]`;
    const header = color ? `\x1b[1;31m${severity}\x1b[0m` : severity;
    const lines = [`${header}: ${message}`];
    for (const location of locations) {
      const where = location.file === undefined
        ? location.screen
        : `${location.file}:${location.line}:${location.column}`;
      const label = location.label ? ` (${location.label})` : "";
      lines.push(`  --> ${where}${label}`);
    }
    for (const note of notes) lines.push(`  = note: ${note}`);
    lines.push(`  = help: ${help}`);
    return lines.join("\n");
  });

  const errors = `${diagnostics.length} ${diagnostics.length === 1 ? "error" : "errors"}`;
  const seen = [
    ...(viewports ? [`${viewports} ${viewports === 1 ? "viewport" : "viewports"}`] : []),
    ...(pictures ? [`${pictures} ${pictures === 1 ? "picture" : "pictures"} (estimated)`] : []),
  ];
  const scope = seen.length ? `across ${seen.join(" and ")}` : "(source only)";
  const summary = [`lowchrome: ${errors} ${scope}`];
  summary.push(...unchecked.map((gap) => `  = not checked: ${gap}`));
  if (fixed.length) {
    const from = allowPath ? ` in ${allowPath}` : "";
    summary.push(...fixed.map((entry) => `  = fixed${from}: ${entry}`));
  }
  return `${[...findings, summary.join("\n")].join("\n\n")}\n`;
}

export function renderJson(diagnostics, { viewports = 0, pictures = 0, unchecked = [], fixed = [], allowPath } = {}) {
  return `${JSON.stringify({
    diagnostics, viewports, ...(pictures && { pictures }), ...(unchecked.length && { unchecked }), fixed, allowPath,
  }, null, 2)}\n`;
}
