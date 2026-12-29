const VERSION = 0;
const STYLE_FORMS = ['raw-color', 'arbitrary', 'inline'];

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const string = value => typeof value === 'string' && value.length > 0;
const position = value => Number.isInteger(value) && value >= 1;
const dimension = value => Number.isFinite(value) && value > 0;
const box = value => Array.isArray(value) && value.length === 4 && value.every(Number.isFinite);

function requireFields(record, fields, kind, fail) {
  if (!object(record)) fail(`invalid ${kind} record`);
  for (const [field, valid] of Object.entries(fields)) {
    if (!valid(record[field])) fail(`invalid or missing ${kind}.${field}`);
  }
}

export function parseIr(text) {
  const ir = { version: VERSION, producer: undefined, styles: [], motions: [], native: [], screens: [], nodes: [] };
  const screens = new Map();
  const nodes = new Map();
  const references = [];
  let header = false;

  for (const [index, raw] of text.split('\n').entries()) {
    if (!raw.trim()) continue;
    const line = index + 1;
    const fail = why => { throw new Error(`line ${line}: ${why}`); };
    let record;
    try {
      record = JSON.parse(raw);
    } catch {
      fail('invalid JSON');
    }
    if (!header) {
      if (!object(record) || record.version !== VERSION) fail(`expected IR version ${VERSION}`);
      if (!string(record.producer)) fail('invalid or missing header.producer');
      ir.producer = record.producer;
      header = true;
      continue;
    }
    if (!object(record)) fail('expected a record object');

    if (Object.hasOwn(record, 'style')) {
      requireFields(record.style, {
        file: string, line: position, column: position,
        form: value => STYLE_FORMS.includes(value), value: string,
      }, 'style', fail);
      ir.styles.push(record.style);
    }
    if (Object.hasOwn(record, 'motion')) {
      requireFields(record.motion, {
        file: string, line: position, column: position, selector: string, value: string,
      }, 'motion', fail);
      ir.motions.push(record.motion);
    }
    if (Object.hasOwn(record, 'native')) {
      requireFields(record.native, {
        file: string, line: position, column: position, property: string, value: string,
      }, 'native', fail);
      ir.native.push(record.native);
    }
    if (Object.hasOwn(record, 'screen')) {
      const screen = record.screen;
      requireFields(screen, { id: string, name: string, width: dimension, height: dimension }, 'screen', fail);
      if (screens.has(screen.id)) fail(`duplicate screen ${screen.id}`);
      screens.set(screen.id, screen);
      ir.screens.push(screen);
    }
    if (Object.hasOwn(record, 'node')) {
      const node = record.node;
      requireFields(node, { screen: string, id: Number.isInteger, tag: string, box }, 'node', fail);
      if (node.textBox !== undefined && !box(node.textBox)) fail('invalid node.textBox');
      if (node.parent !== undefined && !Number.isInteger(node.parent)) fail('invalid node.parent');
      if (!nodes.has(node.screen)) nodes.set(node.screen, new Map());
      const screenNodes = nodes.get(node.screen);
      if (screenNodes.has(node.id)) fail(`duplicate node id ${node.id} in screen ${node.screen}`);
      screenNodes.set(node.id, node);
      references.push({ node, line });
      ir.nodes.push(node);
    }
  }

  if (!header) throw new Error('line 1: missing IR header');

  for (const { node, line } of references) {
    if (!screens.has(node.screen)) throw new Error(`line ${line}: unknown screen ${node.screen}`);
    if (node.parent !== undefined && !nodes.get(node.screen).has(node.parent)) {
      throw new Error(`line ${line}: unknown parent ${node.parent} in screen ${node.screen}`);
    }
  }
  const visited = new Set();
  for (const { node, line } of references) {
    const chain = new Set();
    const screenNodes = nodes.get(node.screen);
    for (let ancestor = node; ancestor && !visited.has(ancestor); ancestor = screenNodes.get(ancestor.parent)) {
      if (chain.has(ancestor)) throw new Error(`line ${line}: cyclic node parents in screen ${node.screen}`);
      chain.add(ancestor);
    }
    for (const ancestor of chain) visited.add(ancestor);
  }
  return ir;
}

// Screens may share a name, but not an id.
export function screenId(seen, base) {
  const occurrence = (seen.get(base) ?? 0) + 1;
  seen.set(base, occurrence);
  return occurrence === 1 ? base : `${base}#${occurrence}`;
}

export function serializeIr({ version, producer, styles, motions = [], native = [], screens, nodes }) {
  const lines = [JSON.stringify({ version, producer })];
  for (const [kind, records] of [
    ['style', styles], ['motion', motions], ['native', native], ['screen', screens], ['node', nodes],
  ]) {
    for (const record of records) lines.push(JSON.stringify({ [kind]: record }));
  }
  return lines.join('\n') + '\n';
}
