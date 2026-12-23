// Facts from gpui element chains in JavaScript, such as div().h(30).rounded(6).child(name).
const isNative = /\bfrom\s*['"]gpui-(?:kit|base)['"]/;
const colorMethods = new Set(['bg', 'text_color', 'border_color']);
const scaleMethods = new Set(['text_size', 'rounded']);
// These pass elements on to the box they are called on.
const contentMethods = new Set(['child', 'children', 'when', 'when_some', 'map']);
const singleLine = new Set(['truncate', 'whitespace_nowrap', 'line_clamp', 'text_ellipsis']);
const scrolls = /^overflow_(?:y_)?scroll/;
// Values a person or a program writes, so their length is not known when the row is designed.
const freeText = /^(?:name|title|label|text|path|message|detail|summary|description|step|command)$/;

function pixels(node) {
  const match = /^(['"]?)(\d+(?:\.\d+)?)(?:px)?\1$/.exec(node?.text ?? '');
  return match ? Number(match[2]) : undefined;
}

function chainOf(node) {
  const calls = [];
  while (node.type === 'call_expression' && node.childForFieldName('function')?.type === 'member_expression') {
    const member = node.childForFieldName('function');
    calls.unshift({
      name: member.childForFieldName('property').text,
      args: node.childForFieldName('arguments').namedChildren.filter(child => child.type !== 'comment'),
    });
    node = member.childForFieldName('object');
  }
  return { base: node, calls };
}

const varies = node => (node.type === 'template_string' && node.namedChildren.some(child => child.type === 'template_substitution'))
  || (node.type === 'member_expression' && freeText.test(node.childForFieldName('property').text));

export function readNative(context, language, source) {
  if (!isNative.test(source)) return false;
  context.parse(language, source, root => {
    const pending = [{ node: root, box: {} }];
    while (pending.length) {
      const { node, box } = pending.pop();
      if (node.type !== 'call_expression') {
        for (const child of node.namedChildren) pending.push({ node: child, box });
        continue;
      }
      const { base, calls } = chainOf(node);
      const has = test => calls.some(({ name }) => test(name));
      const height = calls.findLast(({ name }) => name === 'h' || name === 'size');
      const limited = has(name => name === 'w' || name === 'max_w');
      const own = {
        height: has(name => scrolls.test(name)) ? undefined : pixels(height?.args[0]) ?? box.height,
        line: box.line || has(name => singleLine.has(name)),
        // A box that never shrinks is as wide as its text, unless its width is set.
        roomy: !limited && (box.roomy || has(name => name === 'flex_none')),
      };
      if (!calls.length) {
        for (const child of node.namedChildren) pending.push({ node: child, box });
        continue;
      }
      pending.push({ node: base, box: {} });
      for (const { name, args } of calls) {
        const [value] = args;
        if (scaleMethods.has(name) && pixels(value) !== undefined) {
          context.native(value.startIndex, name, String(pixels(value)));
        } else if (colorMethods.has(name)) {
          for (const literal of value ? [value, ...value.descendantsOfType('string')] : []) {
            const color = literal.type === 'string' ? literal.text.slice(1, -1) : '';
            // A fully transparent colour is no colour.
            if (/^#(?:[\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i.test(color) && !/^#[\da-f]{6}00$/i.test(color)) {
              context.style(literal.startIndex + 1, 'raw-color', color, name);
            }
          }
        } else if (name === 'child' && value && varies(value) && own.height && !own.line && !own.roomy) {
          context.native(value.startIndex, 'wrapping-text', value.text.slice(0, 80));
        }
        for (const arg of args) pending.push({ node: arg, box: contentMethods.has(name) ? own : {} });
      }
    }
  });
  return true;
}
