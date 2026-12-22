const named = new Map(`
aliceblue f0f8ff antiquewhite faebd7 aqua 00ffff aquamarine 7fffd4 azure f0ffff
beige f5f5dc bisque ffe4c4 black 000000 blanchedalmond ffebcd blue 0000ff
blueviolet 8a2be2 brown a52a2a burlywood deb887 cadetblue 5f9ea0 chartreuse 7fff00
chocolate d2691e coral ff7f50 cornflowerblue 6495ed cornsilk fff8dc crimson dc143c
cyan 00ffff darkblue 00008b darkcyan 008b8b darkgoldenrod b8860b darkgray a9a9a9
darkgreen 006400 darkgrey a9a9a9 darkkhaki bdb76b darkmagenta 8b008b
darkolivegreen 556b2f darkorange ff8c00 darkorchid 9932cc darkred 8b0000
darksalmon e9967a darkseagreen 8fbc8f darkslateblue 483d8b darkslategray 2f4f4f
darkslategrey 2f4f4f darkturquoise 00ced1 darkviolet 9400d3 deeppink ff1493
deepskyblue 00bfff dimgray 696969 dimgrey 696969 dodgerblue 1e90ff firebrick b22222
floralwhite fffaf0 forestgreen 228b22 fuchsia ff00ff gainsboro dcdcdc ghostwhite f8f8ff
gold ffd700 goldenrod daa520 gray 808080 green 008000 greenyellow adff2f
grey 808080 honeydew f0fff0 hotpink ff69b4 indianred cd5c5c indigo 4b0082
ivory fffff0 khaki f0e68c lavender e6e6fa lavenderblush fff0f5 lawngreen 7cfc00
lemonchiffon fffacd lightblue add8e6 lightcoral f08080 lightcyan e0ffff
lightgoldenrodyellow fafad2 lightgray d3d3d3 lightgreen 90ee90 lightgrey d3d3d3
lightpink ffb6c1 lightsalmon ffa07a lightseagreen 20b2aa lightskyblue 87cefa
lightslategray 778899 lightslategrey 778899 lightsteelblue b0c4de lightyellow ffffe0
lime 00ff00 limegreen 32cd32 linen faf0e6 magenta ff00ff maroon 800000
mediumaquamarine 66cdaa mediumblue 0000cd mediumorchid ba55d3 mediumpurple 9370db
mediumseagreen 3cb371 mediumslateblue 7b68ee mediumspringgreen 00fa9a mediumturquoise 48d1cc
mediumvioletred c71585 midnightblue 191970 mintcream f5fffa mistyrose ffe4e1 moccasin ffe4b5
navajowhite ffdead navy 000080 oldlace fdf5e6 olive 808000 olivedrab 6b8e23
orange ffa500 orangered ff4500 orchid da70d6 palegoldenrod eee8aa palegreen 98fb98
paleturquoise afeeee palevioletred db7093 papayawhip ffefd5 peachpuff ffdab9 peru cd853f
pink ffc0cb plum dda0dd powderblue b0e0e6 purple 800080 rebeccapurple 663399
red ff0000 rosybrown bc8f8f royalblue 4169e1 saddlebrown 8b4513 salmon fa8072
sandybrown f4a460 seagreen 2e8b57 seashell fff5ee sienna a0522d silver c0c0c0
skyblue 87ceeb slateblue 6a5acd slategray 708090 slategrey 708090 snow fffafa
springgreen 00ff7f steelblue 4682b4 tan d2b48c teal 008080 thistle d8bfd8
tomato ff6347 transparent 00000000 turquoise 40e0d0 violet ee82ee wheat f5deb3
white ffffff whitesmoke f5f5f5 yellow ffff00 yellowgreen 9acd32
`.trim().split(/\s+/).flatMap((word, index, words) => index % 2 ? [] : [[word, words[index + 1]]]));

const numeric = /^([+-]?(?:\d*\.\d+|\d+)(?:e[+-]?\d+)?)(%|deg|grad|rad|turn)?$/;
const angles = { deg: 1, grad: 0.9, rad: 180 / Math.PI, turn: 360 };
const clamp = (value, max = 1) => Math.min(max, Math.max(0, value));
const wrapHue = hue => ((hue % 360) + 360) % 360;

function number(token, scale = 1, unitless = true) {
  if (token === 'none') return 0;
  const match = numeric.exec(token);
  if (!match) return NaN;
  const value = Number(match[1]);
  if (!Number.isFinite(value)) return NaN;
  if (match[2] === '%') return value / 100 * scale;
  return unitless && !match[2] ? value : NaN;
}

function angle(token) {
  if (token === 'none') return 0;
  const match = numeric.exec(token);
  return match ? wrapHue(Number(match[1]) * angles[match[2] ?? 'deg']) : NaN;
}

function splitColor(body, legacyAllowed) {
  if (body.includes(',')) {
    if (!legacyAllowed || body.includes('/')) return [];
    const parts = body.split(',').map(token => token.trim());
    return parts.length === 3 || parts.length === 4 ? parts : [];
  }
  const [components, alpha, ...extra] = body.split('/');
  const parts = components.trim().split(/\s+/);
  if (parts.length !== 3 || extra.length) return [];
  return alpha === undefined ? parts : [...parts, alpha.trim()];
}

function fromHsl(hue, saturation, lightness) {
  const amplitude = saturation * Math.min(lightness, 1 - lightness);
  return [0, 8, 4].map(offset => {
    const sector = (offset + hue / 30) % 12;
    return 255 * (lightness - amplitude * Math.max(-1, Math.min(sector - 3, 9 - sector, 1)));
  });
}

function fromOklab(lightness, a, b) {
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.2914855480 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
  ].map(channel => 255 * (channel <= 0.0031308 ? 12.92 * channel : 1.055 * channel ** (1 / 2.4) - 0.055));
}

/** Parse CSS into sRGB channels in [0,255] and alpha in [0,1]. */
export function parseColor(css) {
  if (typeof css !== 'string') return null;
  const value = css.trim().toLowerCase();
  let hex = named.get(value) ?? (/^#[\da-f]{3,4}$|^#[\da-f]{6}(?:[\da-f]{2})?$/.test(value) ? value.slice(1) : null);
  if (hex) {
    if (hex.length <= 4) hex = [...hex].map(digit => digit + digit).join('');
    const [r, g, b, alpha = 255] = hex.match(/../g).map(pair => Number.parseInt(pair, 16));
    return { r, g, b, a: alpha / 255 };
  }

  const fn = /^(rgb|rgba|hsl|hsla|oklch|oklab|color)\(([^()]*)\)$/.exec(value);
  if (!fn) return null;
  const [, name, body] = fn;
  if (name === 'color' && !/^\s*srgb\s/.test(body)) return null;
  const legacyAllowed = name.startsWith('rgb') || name.startsWith('hsl');
  const components = splitColor(name === 'color' ? body.trim().slice(4) : body, legacyAllowed);
  if (!components.length) return null;
  const [first, second, third, alpha] = components;
  const a = alpha === undefined ? 1 : clamp(number(alpha));
  let rgb;
  if (name.startsWith('rgb')) {
    rgb = [first, second, third].map(token => number(token, 255));
  } else if (name.startsWith('hsl')) {
    rgb = fromHsl(angle(first), clamp(number(second, 1, false)), clamp(number(third, 1, false)));
  } else if (name === 'color') {
    rgb = [first, second, third].map(token => 255 * number(token));
  } else {
    const lightness = clamp(number(first));
    const axis = number(second, 0.4);
    if (name === 'oklch') {
      const hue = angle(third) * Math.PI / 180;
      const chroma = Math.max(0, axis);
      rgb = fromOklab(lightness, chroma * Math.cos(hue), chroma * Math.sin(hue));
    } else {
      rgb = fromOklab(lightness, axis, number(third, 0.4));
    }
  }
  if (!rgb.every(Number.isFinite) || !Number.isFinite(a)) return null;
  const [r, g, b] = rgb.map(channel => clamp(channel, 255));
  return { r, g, b, a };
}

export function over(top, bottom) {
  const remaining = bottom.a * (1 - top.a);
  const a = top.a + remaining;
  if (!a) return { r: 0, g: 0, b: 0, a: 0 };
  return {
    r: (top.r * top.a + bottom.r * remaining) / a,
    g: (top.g * top.a + bottom.g * remaining) / a,
    b: (top.b * top.a + bottom.b * remaining) / a,
    a,
  };
}

function luminance({ r, g, b }) {
  const [red, green, blue] = [r, g, b].map(channel => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

export function contrast(first, second) {
  const a = luminance(first);
  const b = luminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** Return hue in degrees and saturation and lightness in [0,1]. */
export function toHsl({ r, g, b }) {
  const [red, green, blue] = [r / 255, g / 255, b / 255];
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const delta = max - min;
  const l = (max + min) / 2;
  if (!delta) return { h: 0, s: 0, l };

  let hue;
  if (max === red) hue = (green - blue) / delta;
  else if (max === green) hue = (blue - red) / delta + 2;
  else hue = (red - green) / delta + 4;
  return { h: wrapHue(hue * 60), s: delta / (1 - Math.abs(2 * l - 1)), l };
}
