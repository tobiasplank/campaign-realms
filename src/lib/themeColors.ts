/**
 * Every color of a theme, computed from two: a base and an accent (redesign,
 * documentation/20261230_plan_redesign_foundation.md). Lightness is moved in
 * OKLCH until a color reads on the ground and in the wells, so a pair a member
 * picks can never make text unreadable. The built-in themes are written to
 * src/styles/themes.generated.css (`pnpm themes`); own colors are put into the
 * page by BaseDocument.astro.
 */

type Lch = readonly [lightness: number, chroma: number, hue: number];

const HEX = /^#[0-9a-f]{6}$/;

/** A stored or typed color in its one form (`#rrggbb`, lower case), otherwise null */
export function parseHexColor(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const color = raw.trim().toLowerCase();
  return HEX.test(color) ? color : null;
}

const linear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const gamma = (c: number): number => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const clamp01 = (value: number): number => Math.max(0, Math.min(1, value));

const channels = (hex: string): [number, number, number] => [
  linear(parseInt(hex.slice(1, 3), 16) / 255),
  linear(parseInt(hex.slice(3, 5), 16) / 255),
  linear(parseInt(hex.slice(5, 7), 16) / 255),
];

export function toLch(hex: string): Lch {
  const [r, g, b] = channels(hex);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const lightness = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [lightness, Math.hypot(a, bb), Math.atan2(bb, a)];
}

function rgbOf(lightness: number, chroma: number, hue: number): number[] {
  const a = chroma * Math.cos(hue);
  const b = chroma * Math.sin(hue);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

/** The nearest color a screen can show: chroma gives way, lightness and hue stay */
export function toHex(lightness: number, chroma: number, hue: number): string {
  const l = clamp01(lightness);
  let c = chroma;
  for (let step = 0; step < 60; step++) {
    if (rgbOf(l, c, hue).every((v) => v > -0.0005 && v < 1.0005)) break;
    c *= 0.93;
  }
  return `#${rgbOf(l, c, hue)
    .map((v) => Math.round(gamma(clamp01(v)) * 255).toString(16).padStart(2, '0'))
    .join('')}`;
}

function luminance(hex: string): number {
  const [r, g, b] = channels(hex);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast of two opaque colors, 1 to 21 */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** `share` of `over` on `under`, as color-mix in global.css does for surfaces */
const mixHex = (over: string, under: string, share: number): string =>
  `#${[1, 3, 5].map((i) => Math.round(parseInt(over.slice(i, i + 2), 16) * share + parseInt(under.slice(i, i + 2), 16) * (1 - share)).toString(16).padStart(2, '0')).join('')}`;

/** Moves lightness by `step` until the color keeps `min` against every ground */
function readable(from: Lch, step: number, grounds: readonly string[], min: number): string {
  const [, chroma, hue] = from;
  let color = toHex(from[0], chroma, hue);
  for (let l = from[0]; l >= 0 && l <= 1; l += step) {
    color = toHex(l, chroma, hue);
    if (grounds.every((ground) => contrast(color, ground) >= min)) return color;
  }
  return color;
}

/** A light tone of the base over the warm paper every light theme shares */
function paper(lightness: number, chroma: number, hue: number): string {
  const x = 0.0208 * Math.cos(1.5) + chroma * Math.cos(hue);
  const y = 0.0208 * Math.sin(1.5) + chroma * Math.sin(hue);
  return toHex(lightness, Math.hypot(x, y), Math.atan2(y, x));
}

/** The two colors of a theme, and what a built-in one may set apart from them in the dark */
export interface ThemeSeed {
  base: string;
  accent: string;
  /** The accent of the light mode, darker */
  accentLight: string;
  /** Tints ground, wells, quiet text and edges in the dark instead of `base`, which then only acts */
  ground?: string;
  /** Script of what acts in the dark, chosen by hand */
  action?: string;
  /** The painted button in both modes, darkened until its script reads */
  button?: string;
  /** A switch that is on, in both modes */
  switchOn?: string;
}

/** The built-in themes, the default one first (it also stands in `:root` without a theme) */
export const THEME_SEEDS = {
  'warm-coal': { base: '#3f6b3a', accent: '#e2b55c', accentLight: '#8a5a12', ground: '#6e5a45', action: '#b0c99b' },
  'green-forest': { base: '#3f6b3a', accent: '#e2b55c', accentLight: '#8a5a12' },
  'ancient-gold': { base: '#7a5a1e', accent: '#e2b55c', accentLight: '#8a5a12' },
  'midnight-realm': { base: '#2c4f86', accent: '#b4cbf2', accentLight: '#3f5f96' },
  'amethyst-sanctum': { base: '#5f3d8c', accent: '#e6c27a', accentLight: '#8a5a12' },
} as const satisfies Record<string, ThemeSeed>;

/** Share of a status color in the ground of its hints (`--realm-status-*-bg` in global.css) */
export const HINT_SHARE = 0.12;

/** How different two colors look, in OKLab (0.02 is just seen side by side) */
export function distance(a: string, b: string): number {
  const [[l1, c1, h1], [l2, c2, h2]] = [toLch(a), toLch(b)];
  return Math.hypot(l1 - l2, c1 * Math.cos(h1) - c2 * Math.cos(h2), c1 * Math.sin(h1) - c2 * Math.sin(h2));
}

/** The nearest hue that is `clear`; from gold towards green first. None: the hue itself (greys have no other) */
function clearHue(hue: number, clear: (hue: number) => boolean): number {
  for (let turn = 0; turn <= Math.PI; turn += Math.PI / 36) {
    for (const turned of [hue + turn, hue - turn]) if (clear(turned)) return turned;
  }
  return hue;
}

/** Light script on the painted button, the same in every theme */
const BUTTON_INK = '#fbf4e2';

export const THEME_COLOR_NAMES = [
  'ground', 'well', 'ink', 'ink-soft', 'ink-dim',
  'lamp', 'action', 'action-hover', 'edge', 'patch',
  'button', 'button-hover', 'button-pressed', 'button-ink', 'switch-on', 'switch-off',
  'danger', 'danger-line', 'warning', 'success', 'info',
  'forest-deep', 'forest-dark', 'forest', 'forest-light', 'forest-leaf', 'forest-sprout', 'forest-mist',
  'gold-deep', 'gold-dark', 'gold', 'gold-light', 'gold-shimmer',
] as const;
export type ThemeColorName = (typeof THEME_COLOR_NAMES)[number];
export type ThemeColors = Record<ThemeColorName, string>;
export type ThemeMode = 'dark' | 'light';

/**
 * `base` tints ground, surfaces and everything that acts; `accent` is the gold
 * of what is chosen. Both as `#rrggbb` (`parseHexColor`). `apart`: a ground
 * that is not the tone of what acts (`ThemeSeed`).
 */
export function themeColors(base: string, accent: string, mode: ThemeMode, apart: Partial<Omit<ThemeSeed, 'base' | 'accent' | 'accentLight'>> = {}): ThemeColors {
  const [, bC, bH] = toLch(base);
  const [, gC, gH] = toLch(apart.ground ?? base);
  const [aL, aC, aH] = toLch(accent);
  const dark = mode === 'dark';
  const step = dark ? 0.01 : -0.01;
  const ground = dark ? toHex(0.18, Math.min(gC * 0.26, 0.026), gH) : paper(0.95, Math.min(gC, 0.1) * 0.09, gH);
  const well = dark ? toHex(0.26, Math.min(gC * 0.34, 0.034), gH) : paper(0.905, Math.min(gC, 0.1) * 0.14, gH);
  const tint = dark ? '#fff8e8' : '#302412';
  /** Where text stands: the page, wells, panels and a surface under the pointer (global.css) */
  const surfaces = [ground, well, dark ? mixHex(tint, ground, 0.05) : mixHex('#fffaf0', ground, 0.45), mixHex(tint, ground, 0.13)];
  /** A meaning keeps its hue in every theme and reads on its own tinted hint, too */
  const status = (from: Lch): string => {
    let color = '';
    for (let l = from[0]; l > 0 && l < 1; l += step) {
      color = toHex(l, from[1], from[2]);
      const shown = color;
      if (surfaces.every((surface) => contrast(shown, surface) >= 4.9 && contrast(shown, mixHex(shown, surface, HINT_SHARE)) >= 4.5)) break;
    }
    return color;
  };
  const danger = status(dark ? [0.803, 0.095, 0.55] : [0.45, 0.145, 0.53]);
  const warning = status(dark ? [0.84, 0.125, 1.5] : [0.47, 0.11, 1.2]);
  const success = status(dark ? [0.83, 0.1, 2.78] : [0.44, 0.09, 2.75]);
  const info = status(dark ? [0.78, 0.085, 4.35] : [0.46, 0.105, 4.45]);
  const hints = [danger, warning, success, info].flatMap((color) => surfaces.map((surface) => mixHex(color, surface, HINT_SHARE)));
  /** Reads with `min` on ground and wells, with 4.5 (or `min`) on every other surface and hint */
  const on = (from: Lch, min: number): string => {
    const color = readable(from, step, [ground, well], min);
    return readable(toLch(color), step, min < 4.5 ? surfaces : [...surfaces, ...hints], Math.min(min, 4.5));
  };
  // A strong base must not glow, a grey one stays grey
  const actC = Math.min(bC * 1.09, 0.115);
  const lamp = on([dark ? Math.max(aL, 0.72) : Math.min(aL, 0.5), aC, aH], 5.2);
  const act = (hue: number): string => on([dark ? 0.795 : 0.438, actC, hue], 5.5);
  /** What acts must look neither chosen (gold) nor like deleting (red): its hue gives way until it does not */
  const actH = clearHue(bH, (hue) => distance(act(hue), lamp) >= 0.06 && distance(act(hue), danger) >= 0.075);
  const paint = (lightness: number, tone = base): string => {
    const [, chroma, hue] = toLch(tone);
    return readable([lightness, Math.min(chroma, 0.11), hue], -0.01, [BUTTON_INK], 6.5);
  };

  return {
    ground,
    well,
    ink: dark ? on([0.94, 0.022, aH], 9) : on([0.25, Math.min(gC * 0.4, 0.04), gH], 9),
    'ink-soft': dark ? on([0.82, 0.02, gH], 6.5) : on([0.4, Math.min(gC * 0.5, 0.045), gH], 6.5),
    'ink-dim': dark ? on([0.72, 0.024, gH], 4.9) : on([0.47, Math.min(gC * 0.5, 0.045), gH], 4.9),
    lamp,
    action: apart.action ? on(toLch(apart.action), 5.5) : act(actH),
    'action-hover': apart.action ? on([0.87, toLch(apart.action)[1], toLch(apart.action)[2]], 5.5) : on([dark ? 0.87 : 0.36, actC, actH], 5.5),
    edge: on([dark ? 0.6 : 0.58, Math.min(gC * 0.95, 0.1), gH], 3.2),
    patch: dark ? toHex(0.345, Math.min(gC * 0.62, 0.075), gH) : paper(0.855, Math.min(gC * 0.38, 0.046), gH),
    button: paint(0.42, apart.button),
    'button-hover': paint(0.366, apart.button),
    'button-pressed': paint(0.333, apart.button),
    'button-ink': BUTTON_INK,
    'switch-on': paint(0.475, apart.switchOn),
    // Its light knob must stand out from it as it does from the page
    'switch-off': on([dark ? 0.5 : 0.62, Math.min(gC * 0.3, 0.03), gH], 3.1),
    danger,
    warning,
    success,
    info,
    'danger-line': on(dark ? [0.72, 0.13, 0.52] : [0.48, 0.155, 0.6], 3.2),
    'forest-deep': toHex(0.26, Math.min(bC * 0.6, 0.06), bH),
    'forest-dark': toHex(0.35, Math.min(bC * 0.8, 0.08), bH),
    forest: toHex(0.46, Math.min(bC, 0.1), bH),
    'forest-light': toHex(0.58, Math.min(bC * 1.1, 0.12), bH),
    'forest-leaf': toHex(0.7, Math.min(bC * 1.1, 0.12), bH),
    'forest-sprout': toHex(0.79, Math.min(bC * 1.05, 0.11), bH),
    'forest-mist': toHex(0.94, Math.min(bC * 0.4, 0.04), bH),
    'gold-deep': toHex(0.39, Math.min(aC * 0.6, 0.075), aH),
    'gold-dark': toHex(0.53, Math.min(aC * 0.8, 0.095), aH),
    gold: toHex(0.72, Math.min(aC * 0.85, 0.105), aH),
    'gold-light': toHex(0.82, Math.min(aC * 0.85, 0.105), aH),
    'gold-shimmer': toHex(0.94, Math.min(aC * 0.4, 0.05), aH),
  };
}

/** A built-in theme in one mode; ground and script of the dark don't reach the light one */
export const seedColors = (seed: ThemeSeed, mode: ThemeMode): ThemeColors =>
  mode === 'light' ? themeColors(seed.base, seed.accentLight, mode, { button: seed.button, switchOn: seed.switchOn }) : themeColors(seed.base, seed.accent, mode, seed);

/** The colors as custom properties of global.css (`--realm-ground`, ...) */
export const themeDeclarations = (colors: ThemeColors): string => THEME_COLOR_NAMES.map((name) => `--realm-${name}:${colors[name]}`).join(';');

/** Both modes of a member's own colors as a style sheet; only checked colors get in */
export function ownThemeCss(base: string, accent: string): string {
  const [checkedBase, checkedAccent] = [parseHexColor(base), parseHexColor(accent)];
  if (!checkedBase || !checkedAccent) return '';
  const rule = (mode: ThemeMode, selector: string) => `${selector}{${themeDeclarations(themeColors(checkedBase, checkedAccent, mode))}}`;
  return (
    rule('dark', ':root[data-theme="own"],[data-theme-preview="own"]') +
    rule('light', ':root[data-mode="light"][data-theme="own"],:root[data-mode="light"] [data-theme-preview="own"]')
  );
}
