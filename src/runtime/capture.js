// Playwright evaluates this function in the page, without its module scope.
export function captureScreen() {
  const body = document.body;
  if (!body) throw new Error('Page has no body');

  const ignoredTags = new Set(['script', 'style', 'head', 'template', 'noscript']);
  const interactiveRoles = new Set([
    'button', 'link', 'textbox', 'searchbox', 'checkbox', 'radio', 'switch', 'tab',
    'combobox', 'slider', 'spinbutton', 'option', 'listbox', 'menuitem',
    'menuitemcheckbox', 'menuitemradio', 'scrollbar', 'treeitem',
  ]);
  const implicitRoles = {
    button: 'button', textarea: 'textbox', li: 'listitem', nav: 'navigation',
    main: 'main', aside: 'complementary', dialog: 'dialog', ul: 'list', ol: 'list',
    menu: 'list', progress: 'progressbar', meter: 'meter', table: 'table',
    tr: 'row', td: 'cell', thead: 'rowgroup', tbody: 'rowgroup', tfoot: 'rowgroup',
    figure: 'figure', article: 'article', option: 'option',
  };
  const inputRoles = {
    button: 'button', reset: 'button', submit: 'button', image: 'button',
    checkbox: 'checkbox', radio: 'radio', range: 'slider', number: 'spinbutton',
    search: 'searchbox', text: 'textbox', email: 'textbox', tel: 'textbox', url: 'textbox',
  };
  const collapse = value => value?.trim().replace(/\s+/gu, ' ');
  const px = value => Number.parseFloat(value) || 0;
  const styles = new WeakMap();
  function computed(element) {
    if (!styles.has(element)) styles.set(element, getComputedStyle(element));
    return styles.get(element);
  }

  // CSSOM keeps commas and spaces inside functions and quoted arguments.
  function splitCSS(value, separator) {
    const parts = [];
    let depth = 0;
    let quote = '';
    let start = 0;
    for (let i = 0; i < value.length; i++) {
      const character = value[i];
      if (character === '\\') i++;
      else if (quote) {
        if (character === quote) quote = '';
      } else if (character === '"' || character === "'") quote = character;
      else if (character === '(' || character === '[') depth++;
      else if (character === ')' || character === ']') depth--;
      else if (depth === 0 && separator.test(character)) {
        const part = value.slice(start, i).trim();
        if (part) parts.push(part);
        start = i + 1;
      }
    }
    const part = value.slice(start).trim();
    if (part) parts.push(part);
    return parts;
  }

  const hoverSelectors = [];
  function walkRules(sheet, nestedIn) {
    let rules;
    try {
      rules = sheet.cssRules;
    } catch (error) {
      // Cross-origin stylesheets without CORS do not expose their CSSOM.
      if (error.name === 'SecurityError') return;
      throw error;
    }
    for (const rule of rules ?? []) {
      if (rule instanceof CSSImportRule) {
        if (rule.styleSheet && (!rule.media.length || matchMedia(rule.media.mediaText).matches)) {
          walkRules(rule.styleSheet, nestedIn);
        }
      } else if (rule instanceof CSSStyleRule) {
        const selectors = splitCSS(rule.selectorText, /,/u).map(selector => {
          if (!nestedIn) return selector;
          const parent = ':is(' + nestedIn + ')';
          return selector.includes('&') ? selector.replaceAll('&', parent) : parent + ' ' + selector;
        });
        for (const selector of selectors) {
          const substitute = replacement => selector.replace(
            /\\.|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\[(?:\\.|[^\]\\])*\]|:hover\b/giu,
            token => token.toLowerCase() === ':hover' ? replacement : token,
          );
          const hovered = substitute(':is(*)');
          if (hovered !== selector) hoverSelectors.push([hovered, substitute(':not(*)')]);
        }
        walkRules(rule, selectors.join(', '));
      } else if (
        (!(rule instanceof CSSMediaRule) || matchMedia(rule.conditionText).matches) &&
        (!(rule instanceof CSSSupportsRule) || CSS.supports(rule.conditionText))
      ) {
        walkRules(rule, nestedIn);
      }
    }
  }
  for (const sheet of [...document.styleSheets, ...document.adoptedStyleSheets]) {
    if (!sheet.disabled && (!sheet.media.length || matchMedia(sheet.media.mediaText).matches)) walkRules(sheet);
  }

  const xOffset = window.scrollX;
  const yOffset = window.scrollY;
  const box = rect => [rect.left + xOffset, rect.top + yOffset, rect.width, rect.height];
  const range = document.createRange();
  function textBox(nodes) {
    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    for (const node of nodes) {
      if (!node.data.trim()) continue;
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) {
        if (!rect.width || !rect.height) continue;
        left = Math.min(left, rect.left);
        top = Math.min(top, rect.top);
        right = Math.max(right, rect.right);
        bottom = Math.max(bottom, rect.bottom);
      }
    }
    if (left !== Infinity) return [left + xOffset, top + yOffset, right - left, bottom - top];
  }

  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const colorContext = canvas.getContext('2d', { willReadFrequently: true });
  const colors = new Map();
  function rgba(color) {
    if (!colors.has(color)) {
      const rgb = color.match(/^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/u);
      if (rgb) {
        colors.set(color, [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), Number(rgb[4] ?? 1)]);
      } else {
        colorContext.clearRect(0, 0, 1, 1);
        colorContext.fillStyle = color;
        colorContext.fillRect(0, 0, 1, 1);
        const [red, green, blue, alpha] = colorContext.getImageData(0, 0, 1, 1).data;
        colors.set(color, [red, green, blue, alpha / 255]);
      }
    }
    return colors.get(color);
  }

  function over(top, bottom) {
    if (!top || top[3] === 1) return top;
    if (!bottom || top[3] === 0) return bottom;
    const alpha = top[3] + bottom[3] * (1 - top[3]);
    return [0, 1, 2].map(channel => (
      top[channel] * top[3] + bottom[channel] * bottom[3] * (1 - top[3])
    ) / alpha).concat(alpha);
  }

  const linear = channel => channel <= 10.31475 ? channel / 3294.6 : ((channel / 255 + 0.055) / 1.055) ** 2.4;
  const luminance = color => 0.2126 * linear(color[0]) + 0.7152 * linear(color[1]) + 0.0722 * linear(color[2]);
  const white = [255, 255, 255, 1];
  function contrast(element, color) {
    // shortcut: backdrop follows ancestor paints, use paint sampling to account for overlapping siblings.
    let ink = rgba(color);
    let backdrop = [0, 0, 0, 0];
    for (let layer = element; layer; layer = layer.parentElement) {
      const style = computed(layer);
      const fill = style.backgroundImage === 'none' ? rgba(style.backgroundColor) : null;
      const opacity = Number(style.opacity);
      ink = over(ink, fill);
      backdrop = over(backdrop, fill);
      if (opacity < 1) {
        if (ink) ink = [...ink.slice(0, 3), ink[3] * opacity];
        if (backdrop) backdrop = [...backdrop.slice(0, 3), backdrop[3] * opacity];
      }
    }
    if (!ink || !backdrop) return;
    const a = luminance(over(ink, white)) + 0.05;
    const b = luminance(over(backdrop, white)) + 0.05;
    return Math.round(100 * Math.max(a, b) / Math.min(a, b)) / 100;
  }

  function semantics(element, tag) {
    const attr = name => element.getAttribute(name);
    const references = ids => collapse(ids?.trim().split(/\s+/u)
      .map(id => document.getElementById(id)?.textContent ?? '').join(' '));
    const labelled = references(attr('aria-labelledby')) || collapse(attr('aria-label'));
    let role = collapse(attr('role'))?.toLowerCase().split(' ')[0] || implicitRoles[tag];
    if (!role) {
      if (/^h[1-6]$/u.test(tag)) role = 'heading';
      else if ((tag === 'a' || tag === 'area') && element.hasAttribute('href')) role = 'link';
      else if (tag === 'select') role = element.multiple || element.size > 1 ? 'listbox' : 'combobox';
      else if (tag === 'input') {
        role = element.list && ['text', 'email', 'tel', 'url', 'search'].includes(element.type)
          ? 'combobox' : inputRoles[element.type];
      } else if (tag === 'img') role = attr('alt') === '' && !labelled ? 'presentation' : 'img';
      else if (tag === 'header' || tag === 'footer') {
        if (!element.parentElement?.closest('article, aside, main, nav, section')) {
          role = tag === 'header' ? 'banner' : 'contentinfo';
        }
      } else if (tag === 'summary' && element.parentElement?.matches('details') &&
        element.parentElement.querySelector(':scope > summary') === element) role = 'button';
      else if (tag === 'th') role = attr('scope') === 'row' ? 'rowheader' : 'columnheader';
      else if (labelled && tag === 'section') role = 'region';
      else if (labelled && tag === 'form') role = 'form';
    }
    const interactive = interactiveRoles.has(role) ||
      element.matches('button, input:not([type=hidden]), select, textarea, a[href], area[href], audio[controls], video[controls]') ||
      (element.hasAttribute('tabindex') && element.tabIndex >= 0) ||
      (element.isContentEditable && !element.parentElement?.isContentEditable);
    let name;
    if (interactive || role === 'heading') {
      const nativeLabel = element.labels && Array.from(element.labels, label => label.innerText).join(' ');
      const inputLabel = tag === 'input' && (
        element.type === 'image' ? attr('alt') :
          ['button', 'submit', 'reset'].includes(element.type) ? element.value : attr('placeholder')
      );
      name = labelled || collapse(nativeLabel) || collapse(element.innerText) ||
        collapse(inputLabel || attr('title')) || undefined;
    }
    const current = attr('aria-current')?.trim().toLowerCase();
    const selected = element.matches(':checked, :indeterminate, [aria-selected="true" i], [aria-pressed="true" i], [aria-checked="true" i], [aria-checked="mixed" i], [aria-pressed="mixed" i]') ||
      Boolean(current && current !== 'false');
    return {
      role,
      name: name && Array.from(name).slice(0, 80).join(''),
      interactive: interactive || undefined,
      disabled: (element.matches(':disabled') || Boolean(element.closest('[aria-disabled="true" i]'))) || undefined,
      modal: element.matches(':modal, [aria-modal="true" i]') || undefined,
      selected: selected || undefined,
      label: Boolean(element.closest('label')) || undefined,
    };
  }

  function radius(style, bounds) {
    const length = (value, side) => {
      if (value.endsWith('%')) return px(value) * side / 100;
      if (value.includes('%')) {
        const absolute = value.replace(/(-?[\d.]+)%/gu, (_, amount) => Number(amount) * side / 100 + 'px');
        return CSSNumericValue.parse(absolute).to('px').value;
      }
      if (value.startsWith('calc(')) return CSSNumericValue.parse(value).to('px').value;
      return px(value);
    };
    return Math.max(...['TopLeft', 'TopRight', 'BottomLeft', 'BottomRight'].map(corner => {
      const [horizontal, vertical = horizontal] = splitCSS(style['border' + corner + 'Radius'], /\s/u);
      return Math.max(length(horizontal, bounds.width), length(vertical, bounds.height));
    })) || undefined;
  }

  function visual(element, style, bounds, text) {
    const color = style.color;
    const border = ['Top', 'Right', 'Bottom', 'Left'].map(side => (
      style['border' + side + 'Style'] !== 'none' && rgba(style['border' + side + 'Color'])[3]
        ? px(style['border' + side + 'Width']) : 0
    ));
    const padding = [style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft].map(px);
    const shadow = style.boxShadow === 'none' ? undefined : splitCSS(style.boxShadow, /,/u)
      .filter(layer => {
        const color = splitCSS(layer, /\s/u).find(token => /^[a-z-]+\(/iu.test(token));
        return !color || rgba(color)[3] > 0;
      }).join(', ') || undefined;
    let font;
    if (text) {
      let lineHeight = px(style.lineHeight);
      if (style.lineHeight === 'normal') {
        colorContext.font = style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily;
        const metrics = colorContext.measureText('M');
        lineHeight = metrics.fontBoundingBoxAscent + metrics.fontBoundingBoxDescent;
      }
      font = { family: style.fontFamily, size: px(style.fontSize), weight: px(style.fontWeight), lineHeight };
    }
    return {
      font,
      color,
      background: rgba(style.backgroundColor)[3] > 0 ? style.backgroundColor : undefined,
      backgroundImage: style.backgroundImage === 'none' ? undefined : style.backgroundImage,
      backgroundClip: splitCSS(style.backgroundClip, /,/u).includes('text') ? 'text' : undefined,
      border: border.some(Boolean) ? border : undefined,
      radius: radius(style, bounds),
      shadow,
      backdropFilter: style.backdropFilter === 'none' ? undefined : style.backdropFilter,
      padding: padding.some(Boolean) ? padding : undefined,
      display: style.display,
      position: style.position === 'static' ? undefined : style.position,
      cursor: style.cursor === 'auto' ? undefined : style.cursor,
      alignItems: /\b(?:flex|grid)\b/u.test(style.display) ? style.alignItems : undefined,
      contrast: text ? contrast(element, color) : undefined,
    };
  }

  function hints(element) {
    const svelte = element.__svelte_meta?.loc;
    const fiber = Object.getOwnPropertyNames(element).find(name => name.startsWith('__reactFiber$'));
    const react = fiber && element[fiber]?._debugSource;
    return {
      attribute: element.getAttribute('data-source'),
      svelte: svelte && { file: svelte.file, line: svelte.line, column: svelte.column, char: svelte.char },
      react: react && { fileName: react.fileName, lineNumber: react.lineNumber, columnNumber: react.columnNumber },
    };
  }

  const nodes = [];
  const parents = new WeakMap();
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_ELEMENT, element => {
    if (element.parentElement?.localName === 'svg' || ignoredTags.has(element.localName)) {
      return NodeFilter.FILTER_REJECT;
    }
    const style = computed(element);
    if (style.display === 'none' || Number(style.opacity) === 0) return NodeFilter.FILTER_REJECT;
    return NodeFilter.FILTER_ACCEPT;
  });

  for (let element = body; element; element = walker.nextNode()) {
    const tag = element.localName.toLowerCase();
    const style = computed(element);
    const parent = parents.get(element.parentElement);
    const bounds = element.getBoundingClientRect();
    const clipped = bounds.width <= 1 && bounds.height <= 1 && (
      style.clip !== 'auto' || style.clipPath !== 'none' || /^(?:hidden|clip)$/u.test(style.overflow)
    );
    if (element !== body && (style.visibility !== 'visible' || clipped ||
      ((!bounds.width || !bounds.height) && !element.childElementCount))) {
      parents.set(element, parent);
      continue;
    }
    const id = nodes.length + 1;
    parents.set(element, id);
    const textNodes = Array.from(element.childNodes).filter(node => node.nodeType === Node.TEXT_NODE);
    const text = collapse(textNodes.map(node => node.data).join('')) || undefined;
    const hover = hoverSelectors.some(([on, off]) => element.matches(on) !== element.matches(off));
    nodes.push({
      node: {
        id, parent, tag, box: box(bounds),
        class: element.getAttribute('class') || undefined,
        text,
        textBox: text ? textBox(textNodes) : undefined,
        hover: hover || undefined,
        ...semantics(element, tag),
        ...visual(element, style, bounds, text),
      },
      hints: hints(element),
    });
  }
  return nodes;
}
