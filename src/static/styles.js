import { parseColor } from '../color.js';

const colorFunction = /^(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|device-cmyk)$/i;
const tokenFunction = /^(?:var|theme)$/i;
const colorProperty = /(?:^|-)color$|^(?:background|background-image|border(?:-(?:block|inline)(?:-(?:start|end))?|-(?:top|right|bottom|left))?|outline|box-shadow|text-shadow|text-decoration|column-rule|fill|stroke|caret|filter|backdrop-filter)$/i;
const colorUtility = /^!?(?:accent|bg|border(?:-[xysetrbl])?|caret|decoration|divide|drop-shadow|fill|from|inset-ring|inset-shadow|outline|placeholder|ring|ring-offset|shadow|stroke|text|text-shadow|to|via)-$/;
const lengthUnit = /^(?:px|cm|mm|q|in|pc|pt|r?(?:em|ex|ch|cap|ic|lh)|[sld]?v(?:w|h|i|b|min|max)|cq(?:w|h|i|b|min|max))$/i;
const pixelProperty = /(?:^|-)(?:width|height|size|gap|basis|radius)$|^(?:padding|margin|inset|scroll-padding|scroll-margin)(?:-|$)|^(?:top|right|bottom|left|outline-offset|letter-spacing|word-spacing|text-indent|text-underline-offset|text-decoration-thickness|offset-distance|perspective)$/i;
const unitlessProperty = new Set(['border-image-width', 'line-height', 'stroke-width']);
const motionProperty = /^view-transition-name$/i;
// The selector list of the rule holding a declaration, so a linter knows which box a value lands on.
const ruleSelector = declaration => {
  const rule = declaration.parent?.parent;
  return rule?.type === 'rule_set' ? rule.firstNamedChild?.text : undefined;
};
// Tailwind arbitrary variants name a generated box: `before:[view-transition-name:nav]`.
const motionClass = token => {
  const value = /\[view-transition-name:([^\]]+)\]/i.exec(token)?.[1];
  if (!value) return;
  const box = /(?:^|:)before:|\[&+:{1,2}before\]:/i.test(token) ? '::before'
    : /(?:^|:)after:|\[&+:{1,2}after\]:/i.test(token) ? '::after' : undefined;
  return box && { box, value };
};
const presentationColors = new Set(['color', 'fill', 'stroke', 'stop-color', 'flood-color', 'lighting-color']);
const kebabCase = name => name.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`);

function readValue(node, found, form, colorContext) {
  if (node.type === 'color_value') {
    if (parseColor(node.text)) found(node);
    return;
  }
  if (node.type === 'plain_value') {
    if (colorContext && node.text.toLowerCase() !== 'transparent' && parseColor(node.text)) found(node);
    return;
  }
  if (node.type === 'integer_value' || node.type === 'float_value') {
    const unit = node.firstNamedChild?.text ?? '';
    if ((form === 'inline' && /^px$/i.test(unit)) || (form === 'arbitrary' && lengthUnit.test(unit))) found(node);
    return;
  }
  if (node.type === 'call_expression') {
    const name = node.firstNamedChild?.text ?? '';
    if (tokenFunction.test(name) || /^(?:url|src|attr|selector)$/i.test(name) ||
        (form === 'arbitrary' && /^calc$/i.test(name))) return;
    if (colorFunction.test(name)) {
      const hasToken = node.descendantsOfType('function_name').some(fn => tokenFunction.test(fn.text));
      if (!hasToken && !node.hasError && node.lastNamedChild?.namedChildCount) found(node);
      return;
    }
    colorContext = /gradient$|^(?:drop-shadow|color-mix|light-dark)$/i.test(name);
  }
  if (node.type === 'string_value' || node.type === 'ERROR') return;
  for (const child of node.namedChildren) readValue(child, found, form, colorContext);
}

export function readCss(context, source, offset, inline = false) {
  const text = inline ? `x{${source}}` : source;
  const base = inline ? offset - 2 : offset;
  const form = inline ? 'inline' : 'raw-color';
  context.parse('css', text, root => {
    for (const node of root.descendantsOfType(['declaration', 'at_rule', 'postcss_statement'])) {
      const first = node.firstNamedChild;
      if (first?.text === '@apply') {
        const classes = text.slice(first.endIndex, node.endIndex).replace(/;$/, '')
          .replace(/\/\*[\s\S]*?\*\//g, comment => ' '.repeat(comment.length));
        readClasses(context, classes, base + first.endIndex);
      }
      if (node.type !== 'declaration' || first?.type !== 'property_name' || first.text.startsWith('--') ||
          node.parent?.parent?.firstNamedChild?.text === '@property') {
        continue;
      }
      const property = first.text;
      if (!inline && motionProperty.test(property)) {
        const selector = ruleSelector(node);
        const value = node.namedChildren.slice(1).map(child => child.text).join(' ').trim();
        if (selector && value) context.motion(base + first.startIndex, selector, value);
      }
      for (const value of node.namedChildren.slice(1)) {
        readValue(value, literal => {
          context.style(base + literal.startIndex, form, literal.text, property);
        }, form, colorProperty.test(property));
      }
    }
  });
}

export function readInlineValue(context, property, value, offset, numeric = false) {
  if (property.startsWith('--')) return;
  const cssProperty = kebabCase(property);
  if (numeric) {
    if (Number(value) && Number.isFinite(Number(value)) &&
        pixelProperty.test(cssProperty) && !unitlessProperty.has(cssProperty)) {
      context.style(offset, 'inline', value, property);
    }
    return;
  }
  readPropertyValue(context, property, cssProperty, value, offset, 'inline');
}

export function readPresentationColor(context, name, value, offset) {
  const property = kebabCase(name);
  if (presentationColors.has(property)) {
    readPropertyValue(context, property, property, value, offset, 'raw-color');
  }
}

function readPropertyValue(context, property, cssProperty, value, offset, form) {
  readDeclarationValue(context, cssProperty, value, form, (literal, index) => {
    context.style(offset + index, form, literal.text, property);
  });
}

function readDeclarationValue(context, cssProperty, value, form, found) {
  if (!/^[a-z-]+$/.test(cssProperty)) return;
  const prefix = `x{${cssProperty}:`;
  context.parse('css', `${prefix}${value}}`, root => {
    const declaration = root.descendantsOfType('declaration')[0];
    for (const child of declaration?.namedChildren.slice(1) ?? []) {
      readValue(child, literal => found(literal, literal.startIndex - prefix.length), form, colorProperty.test(cssProperty));
    }
  });
}

function arbitraryParts(token) {
  let depth = 0;
  let start = 0;
  let utility = 0;
  let values = [];
  for (let i = 0; i < token.length; i++) {
    switch (token[i]) {
      case '\\':
        i++;
        break;
      case '[':
        if (depth++ === 0) start = i;
        break;
      case ']':
        if (depth === 0) return [];
        if (--depth === 0) {
          const prefix = token.slice(utility, start);
          if (!/^(?:!?-?[\w-]+-|!?)$/.test(prefix) && !prefix.endsWith('/')) return [];
          values.push({ value: token.slice(start + 1, i), prefix, property: prefix === '' || prefix === '!' });
        }
        break;
      case ':':
        if (depth === 0) {
          utility = i + 1;
          values = [];
        }
        break;
    }
  }
  return depth === 0 && !/^(?:aria|data|supports|group|peer|has)-\[/.test(token.slice(utility))
    ? values : [];
}

function hasArbitraryLiteral(context, { value, property, prefix }) {
  const label = /^([a-z][a-z-]*):/i.exec(value);
  if (property && !label) return false;
  const content = value.slice(label?.[0].length ?? 0);
  if (/^--[\w-]+$/.test(content)) return false;
  const colorHint = label ? /^color$/i.test(label[1]) : colorUtility.test(prefix);
  const cssProperty = property ? label[1].toLowerCase() : (colorHint ? 'color' : 'value');
  const decoded = content.replace(/\\_|_/g, part => part === '_' ? ' ' : '_');
  let found = false;
  readDeclarationValue(context, cssProperty, decoded, 'arbitrary', () => { found = true; });
  return found;
}

export function readClasses(context, source, offset, openStart = false, openEnd = false) {
  for (const match of source.matchAll(/\S+/g)) {
    const token = match[0];
    if ((openStart && match.index === 0) || (openEnd && match.index + token.length === source.length)) {
      continue;
    }
    const motion = motionClass(token);
    if (motion) context.motion(offset + match.index, motion.box, motion.value);
    const leaked = arbitraryParts(token).find(part => hasArbitraryLiteral(context, part));
    if (leaked) {
      const property = leaked.property ? /^([a-z-]+):/i.exec(leaked.value)?.[1] : undefined;
      context.style(offset + match.index, 'arbitrary', token, property);
    }
  }
}
