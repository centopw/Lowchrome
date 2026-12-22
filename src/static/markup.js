import { readClasses, readCss, readInlineValue, readPresentationColor } from './styles.js';

const classHelpers = new Set(['cn', 'clsx']);
const jsxOpening = ['jsx_opening_element', 'jsx_self_closing_element'];
const htmlOpening = ['start_tag', 'self_closing_tag'];
const textEntities = new Map([
  ['amp', '&'], ['lt', '<'], ['gt', '>'], ['quot', '"'], ['apos', "'"], ['nbsp', '\u00a0'],
]);
const whitespace = text => text.trim().replace(/\s+/gu, ' ');

function decodeMarkup(text) {
  let known = true;
  const decoded = text.replace(/&(#x[\da-f]+|#\d+|[a-z][\da-z]*);/gi, (_, entity) => {
    const value = entity[0] === '#' ? Number(entity.replace(/^#x/i, '0x').replace(/^#/, '')) : NaN;
    if (value > 0 && value <= 0x10ffff && (value < 0x80 || value >= 0xa0) &&
        !(value >= 0xd800 && value <= 0xdfff)) return String.fromCodePoint(value);
    if (textEntities.has(entity)) return textEntities.get(entity);
    known = false;
    return '';
  });
  return known ? decoded : undefined;
}

function unwrapped(node) {
  while (['jsx_expression', 'parenthesized_expression', 'as_expression', 'satisfies_expression',
    'non_null_expression'].includes(node?.type)) {
    node = node.namedChildren.find(child => child.type !== 'comment');
  }
  return node;
}

function stringContent(node) {
  if (node?.type === 'string' ||
      (node?.type === 'template_string' && !node.namedChildren.some(child => child.type === 'template_substitution'))) {
    return node.text.slice(1, -1);
  }
}

function branches(node) {
  if (node.type === 'ternary_expression') {
    return [node.childForFieldName('consequence'), node.childForFieldName('alternative')];
  }
  if (node.type === 'binary_expression') {
    const operator = node.childForFieldName('operator')?.type;
    if (operator === '&&') return [node.childForFieldName('right')];
    if (operator === '||' || operator === '??') {
      return [node.childForFieldName('left'), node.childForFieldName('right')];
    }
  }
  return [];
}

function classExpression(context, value, offset) {
  const node = unwrapped(value);
  if (!node) return;
  const literal = stringContent(node);
  if (literal !== undefined) {
    readClasses(context, literal, offset + node.startIndex + 1);
  } else if (node.type === 'template_string') {
    const end = node.endIndex - 1;
    let start = node.startIndex + 1;
    for (const part of node.namedChildren.filter(child => child.type === 'template_substitution')) {
      readClasses(context, node.text.slice(start - node.startIndex, part.startIndex - node.startIndex),
        offset + start, start !== node.startIndex + 1, true);
      start = part.endIndex;
    }
    readClasses(context, node.text.slice(start - node.startIndex, end - node.startIndex), offset + start, true);
  } else if (node.type === 'array' || node.type === 'arguments') {
    for (const child of node.namedChildren) classExpression(context, child, offset);
  } else if (node.type === 'object') {
    for (const pair of node.namedChildren) {
      const key = pair.childForFieldName('key');
      if (key?.type === 'string') classExpression(context, key, offset);
    }
  } else {
    for (const child of branches(node)) classExpression(context, child, offset);
  }
}

function styleProperty(context, property, value, offset, numeric) {
  const node = unwrapped(value);
  if (!node) return;
  const literal = stringContent(node);
  if (literal !== undefined) readInlineValue(context, property, literal, offset + node.startIndex + 1);
  else if (numeric && (node.type === 'number' || (node.type === 'unary_expression' && /^[+-][\d.]/.test(node.text)))) {
    readInlineValue(context, property, node.text, offset + node.startIndex, true);
  } else {
    for (const child of branches(node)) styleProperty(context, property, child, offset, numeric);
  }
}

function styleExpression(context, value, offset, numeric = true) {
  const node = unwrapped(value);
  if (!node) return;
  const literal = stringContent(node);
  if (literal !== undefined) {
    readCss(context, literal, offset + node.startIndex + 1, true);
  } else if (node.type === 'object') {
    for (const pair of node.namedChildren) {
      const key = pair.childForFieldName('key');
      const property = key?.type === 'property_identifier' ? key.text : stringContent(key);
      if (!property) continue;
      styleProperty(context, property, pair.childForFieldName('value'), offset, numeric);
    }
  } else {
    const values = node.type === 'array' ? node.namedChildren : branches(node);
    for (const child of values) styleExpression(context, child, offset, numeric);
  }
}

function jsxText(element) {
  let text = '';
  for (const node of element.namedChildren) {
    if (node.type === 'html_character_reference') {
      const value = decodeMarkup(node.text);
      if (value === undefined) return;
      text += value;
    } else if (node.type === 'jsx_text') {
      const lines = node.text.split(/\r\n|[\r\n]/);
      text += lines.map((line, i) => {
        if (i > 0) line = line.trimStart();
        if (i < lines.length - 1) line = line.trimEnd();
        return line;
      }).filter(Boolean).join(' ');
    } else if (node.type === 'jsx_expression') {
      const child = unwrapped(node);
      if (!child) continue;
      const value = stringContent(child);
      if (value === undefined || value.includes('\\')) return;
      text += value;
    }
  }
  return whitespace(text);
}

function readJsx(context, element, offset) {
  const opening = element.childForFieldName('open_tag') ?? element;
  const tag = opening.childForFieldName('name')?.text;
  let className;
  let dynamicClass = false;
  for (const attr of opening.childrenForFieldName('attribute')) {
    if (attr.type === 'jsx_expression') dynamicClass = true;
    if (attr.type !== 'jsx_attribute') continue;
    const [name, value] = attr.namedChildren;
    if (name.text === 'className' || name.text === 'class') {
      if (value?.type === 'string') {
        const raw = stringContent(value);
        readClasses(context, raw, offset + value.startIndex + 1);
        className = decodeMarkup(raw);
      } else {
        classExpression(context, value, offset);
        className = stringContent(unwrapped(value));
        if (className?.includes('\\')) className = undefined;
      }
      dynamicClass = className === undefined;
    } else if (name.text === 'style') {
      styleExpression(context, value, offset);
    } else {
      const node = unwrapped(value);
      const literal = stringContent(node);
      if (literal !== undefined) {
        readPresentationColor(context, name.text, literal, offset + node.startIndex + 1);
      }
    }
  }
  if (tag && /^[a-z][\w:-]*$/.test(tag) && !dynamicClass) {
    context.element(offset + opening.startIndex, tag.toLowerCase(), className, jsxText(element));
  }
}

function readJsTree(context, root, offset) {
  for (const node of root.descendantsOfType(['call_expression', 'jsx_element', 'jsx_self_closing_element'])) {
    if (node.type === 'call_expression') {
      const callee = node.childForFieldName('function');
      if (callee?.type === 'identifier' && classHelpers.has(callee.text)) {
        classExpression(context, node.childForFieldName('arguments'), offset);
      }
    } else {
      readJsx(context, node, offset);
    }
  }
}

export function readScript(context, language, source, offset) {
  context.parse(language, source, root => readJsTree(context, root, offset));
}

function readExpression(context, source, offset, visit) {
  return context.parse('typescript', `(${source})`, root => {
    const expression = root.firstNamedChild?.firstNamedChild;
    const result = visit(expression, offset - 1);
    readJsTree(context, root, offset - 1);
    return result;
  });
}

function braceEnd(context, source, start, limit, hint) {
  const prefix = '<x p=';
  let end = Math.min(limit, Math.max(start + 64, hint));
  for (;;) {
    const length = context.parse('tsx', prefix + source.slice(start, end) + ' />', root => {
      const expression = root.descendantsOfType('jsx_expression')
        .find(node => node.startIndex === prefix.length);
      if (expression?.lastChild?.type === '}' && !expression.lastChild.isMissing) {
        return expression.endIndex - prefix.length;
      }
    });
    if (length) return start + length;
    if (end === limit) return;
    end = Math.min(limit, start + 2 * (end - start));
  }
}

function maskRanges(source, ranges) {
  const masked = [];
  let end = 0;
  for (const [start, nextEnd] of ranges) {
    masked.push(source.slice(end, start), 'x'.repeat(nextEnd - start));
    end = nextEnd;
  }
  return masked.join('') + source.slice(end);
}

function svelteMarkup(context, source) {
  let markup = source;
  for (;;) {
    const ranges = context.parse('html', markup, root => {
      const ranges = [];
      let previousEnd = 0;
      for (const tag of root.descendantsOfType(htmlOpening)) {
        for (const attr of tag.namedChildren.filter(node => node.type === 'attribute')) {
          const candidate = attr.namedChildren.find(node =>
            ['attribute_name', 'attribute_value'].includes(node.type) && node.text.startsWith('{'));
          if (!candidate || candidate.startIndex < previousEnd) continue;
          const start = candidate.startIndex;
          const end = braceEnd(context, source, start, source.length, tag.endIndex);
          if (end) {
            ranges.push([start, end]);
            previousEnd = end;
          }
        }
      }
      return ranges;
    });
    if (!ranges.length) return markup;
    // HTML can now find the end of the tag without changing source offsets.
    markup = maskRanges(markup, ranges);
  }
}

function htmlAttributes(tag, source) {
  const attributes = [];
  for (const attr of tag.namedChildren.filter(node => node.type === 'attribute')) {
    const [name, value] = attr.namedChildren;
    const quoted = value?.type === 'quoted_attribute_value';
    const start = (value?.startIndex ?? name.endIndex) + Number(quoted);
    const end = (value?.endIndex ?? name.endIndex) - Number(quoted);
    attributes.push({
      name: source.slice(name.startIndex, name.endIndex).toLowerCase(),
      value: source.slice(start, end),
      start,
      quoted,
    });
  }
  return attributes;
}

function* svelteExpressions(context, value) {
  for (let brace = value.indexOf('{'); brace >= 0;) {
    const end = braceEnd(context, value, brace, value.length, value.length);
    if (!end) return;
    yield [brace, end];
    brace = value.indexOf('{', end);
  }
}

function svelteClass(context, value, offset) {
  let start = 0;
  for (const [brace, end] of svelteExpressions(context, value)) {
    readClasses(context, value.slice(start, brace), offset + start, start > 0, true);
    readExpression(context, value.slice(brace + 1, end - 1), offset + brace + 1, (node, base) => {
      classExpression(context, node, base);
    });
    start = end;
  }
  readClasses(context, value.slice(start), offset + start, start > 0);
}

function htmlText(element, opening, source, ext) {
  let end = opening.endIndex;
  let text = '';
  for (const child of element.namedChildren.slice(1)) {
    text += source.slice(end, child.startIndex);
    if (child.type === 'text' || child.type === 'entity') text += child.text;
    else if (child.type === 'ERROR') return;
    end = child.endIndex;
  }
  if ((ext === '.vue' && text.includes('{{')) || (ext === '.svelte' && text.includes('{'))) return;
  const decoded = decodeMarkup(text);
  return decoded === undefined ? undefined : whitespace(decoded);
}

function readHtmlElement(context, element, source, ext) {
  const opening = element.firstNamedChild;
  const nameNode = opening?.firstNamedChild;
  if (!nameNode || !htmlOpening.includes(opening.type) ||
      nameNode.startIndex !== opening.startIndex + 1 || opening.lastChild?.isMissing) return;
  const tag = nameNode.text.toLowerCase();
  let className;
  let classSeen = false;
  let dynamicClass = false;
  for (const { name, value, start, quoted } of htmlAttributes(opening, source)) {
    const boundClass = ext === '.vue' && (name === ':class' || name === 'v-bind:class');
    if (name === 'class' || boundClass) {
      if (boundClass || (ext === '.svelte' && !quoted && value.startsWith('{'))) {
        const braced = !boundClass;
        const expression = braced ? value.slice(1, -1) : value;
        className = readExpression(context, expression, start + Number(braced), (node, base) => {
          classExpression(context, node, base);
          const literal = stringContent(unwrapped(node));
          if (literal !== undefined && !literal.includes('\\')) return literal;
        });
      } else if (ext === '.svelte' && value.includes('{')) {
        svelteClass(context, value, start);
        className = undefined;
      } else {
        readClasses(context, value, start);
        className = decodeMarkup(value);
      }
      dynamicClass ||= classSeen || className === undefined;
      classSeen = true;
    } else if (name === 'style') {
      if (ext === '.svelte' && !quoted && value.startsWith('{')) {
        readExpression(context, value.slice(1, -1), start + 1, (node, base) => styleExpression(context, node, base, false));
      } else if (ext === '.svelte' && value.includes('{')) {
        const css = maskRanges(value, svelteExpressions(context, value));
        readCss(context, css, start, true);
      } else {
        readCss(context, value, start, true);
      }
    } else if (ext === '.vue' && (name === ':style' || name === 'v-bind:style')) {
      readExpression(context, value, start, (node, base) => styleExpression(context, node, base, false));
    } else if (ext === '.svelte' && name.startsWith('style:')) {
      const property = name.slice(6).split('|')[0];
      if (value.startsWith('{') && value.endsWith('}')) {
        readExpression(context, value.slice(1, -1), start + 1, (node, base) => styleProperty(context, property, node, base, false));
      } else {
        readInlineValue(context, property, value, start);
      }
    } else if ((ext === '.svelte' && (name.startsWith('class:') || name.startsWith('{...'))) ||
               (ext === '.vue' && name === 'v-bind')) {
      dynamicClass = true;
    } else {
      readPresentationColor(context, name, value, start);
    }
  }
  if (!dynamicClass && !['template', 'head', 'script', 'style'].includes(tag)) {
    context.element(opening.startIndex, tag, className, htmlText(element, opening, source, ext));
  }
}

export function readMarkup(context, source, ext) {
  const markup = ext === '.svelte' ? svelteMarkup(context, source) : source;
  context.parse('html', markup, root => {
    for (const node of root.descendantsOfType(['element', 'script_element', 'style_element'])) {
      if (node.type === 'element') {
        readHtmlElement(context, node, source, ext);
        continue;
      }
      const content = node.namedChildren.find(child => child.type === 'raw_text');
      if (!content) continue;
      const attributes = htmlAttributes(node.firstNamedChild, source);
      const lang = attributes.find(attr => attr.name === 'lang')?.value;
      const type = attributes.find(attr => attr.name === 'type')?.value;
      const text = source.slice(content.startIndex, content.endIndex);
      if (node.type === 'style_element' && (!lang || lang === 'css') && (!type || type === 'text/css')) {
        readCss(context, text, content.startIndex);
      } else if (node.type === 'script_element' &&
                 (!type || /^(?:module|(?:text|application)\/(?:java|ecma)script)$/i.test(type))) {
        const language = lang === 'ts' ? 'typescript' : lang === 'tsx' ? 'tsx' : 'javascript';
        readScript(context, language, text, content.startIndex);
      }
    }
  });
}
