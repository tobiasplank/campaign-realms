/**
 * Every color of a theme, computed from three: ground, main tone (buttons,
 * links, seal) and accent (what is chosen; redesign,
 * documentation/20261230_plan_redesign_foundation.md). Lightness is moved in
 * OKLCH until a color reads on the ground and in the wells, so colors a member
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
export const mixHex = (over: string, under: string, share: number): string =>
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

/** Colors of a built-in theme chosen by hand; words are still moved until they read everywhere */
type LightColors = Record<'ground' | 'well' | 'ink' | 'ink-soft' | 'ink-dim' | 'lamp' | 'action' | 'button' | 'switch-on' | 'seal', string> & {
  /** Another red, where the usual one stands too close to what acts */
  danger?: string;
};
type DarkColors = LightColors & Record<'edge' | 'patch', string>;

export interface ThemeSeed {
  /** The tone of what acts: buttons, links, switches and the seal */
  main: string;
  dark: DarkColors;
  light: LightColors;
}

/** The built-in themes, the default one first (it also stands in `:root` without a theme) */
export const THEME_SEEDS = {
  'warm-coal': {
    main: '#7c401c',
    dark: { ground: '#15110d', well: '#29231d', ink: '#f2eadb', 'ink-soft': '#cdc2b7', 'ink-dim': '#afa295', lamp: '#e2b55c', action: '#eacba0', edge: '#8f7c69', patch: '#42372b', button: '#7c401c', 'switch-on': '#a65c2d', seal: '#a65c2d' },
    light: { ground: '#f6eddd', well: '#e8decd', ink: '#272019', 'ink-soft': '#4f463c', 'ink-dim': '#63594f', lamp: '#6e4e00', action: '#7d3108', danger: '#a81226', button: '#7c401c', 'switch-on': '#a65c2d', seal: '#8a481f' },
  },
  'green-forest': {
    main: '#2c582b',
    dark: { ground: '#0c140b', well: '#1c281a', ink: '#f2eadb', 'ink-soft': '#bdc8bc', 'ink-dim': '#9ca99b', lamp: '#e2b55c', action: '#9fcb8c', edge: '#6f8f67', patch: '#2b3b27', button: '#2c582b', 'switch-on': '#3f7a3c', seal: '#2f7a58' },
    light: { ground: '#f2efdc', well: '#e2e1cb', ink: '#172616', 'ink-soft': '#3a4e37', 'ink-dim': '#4d614a', lamp: '#7c500e', action: '#2f5f2c', button: '#2c582b', 'switch-on': '#3f7a3c', seal: '#26694b' },
  },
  'raven-black': {
    main: '#4a545d',
    dark: { ground: '#0b0b0c', well: '#1c1d1e', ink: '#f2eadb', 'ink-soft': '#c5c6c7', 'ink-dim': '#9fa3a7', lamp: '#e2b55c', action: '#c6d0d7', edge: '#7c8186', patch: '#2e3032', button: '#4a545d', 'switch-on': '#7f8992', seal: '#666e76' },
    light: { ground: '#f4eee0', well: '#e5dfd2', ink: '#202224', 'ink-soft': '#45484b', 'ink-dim': '#585b5e', lamp: '#7c500e', action: '#4a545d', button: '#4a545d', 'switch-on': '#7f8992', seal: '#4b5259' },
  },
  'dark-wood': {
    main: '#6b4816',
    dark: { ground: '#1a0f07', well: '#2f2014', ink: '#f2eadb', 'ink-soft': '#cec1b7', 'ink-dim': '#b0a196', lamp: '#a9c08a', action: '#ecd3a2', edge: '#a5744a', patch: '#4f3117', button: '#6b4816', 'switch-on': '#96691f', seal: '#96691f' },
    light: { ground: '#f9edda', well: '#edddc8', ink: '#2f1d0e', 'ink-soft': '#5a422f', 'ink-dim': '#6e5541', lamp: '#4f6430', action: '#6b4816', button: '#6b4816', 'switch-on': '#96691f', seal: '#7d5617' },
  },
  'night-blue': {
    main: '#2c4f8c',
    dark: { ground: '#0b121c', well: '#1b2433', ink: '#f2eadb', 'ink-soft': '#bdc5d1', 'ink-dim': '#9ca5b4', lamp: '#e2b55c', action: '#a9c8f2', edge: '#6281b2', patch: '#273957', button: '#2c4f8c', 'switch-on': '#2f5fb3', seal: '#2f5fb3' },
    light: { ground: '#f2eee5', well: '#e1e0da', ink: '#172233', 'ink-soft': '#394860', 'ink-dim': '#4c5c74', lamp: '#7c500e', action: '#2c4f8c', button: '#2c4f8c', 'switch-on': '#2f5fb3', seal: '#264e97' },
  },
  plum: {
    main: '#7a3560',
    dark: { ground: '#1a0d14', well: '#301d27', ink: '#f2eadb', 'ink-soft': '#cebfc7', 'ink-dim': '#b09fa8', lamp: '#e2b55c', action: '#ecb9d3', edge: '#a66a8b', patch: '#4f2c40', button: '#7a3560', 'switch-on': '#93427a', seal: '#93427a' },
    light: { ground: '#f9ece1', well: '#eddcd3', ink: '#2f1a26', 'ink-soft': '#5a3e4d', 'ink-dim': '#6e5160', lamp: '#7c500e', action: '#7a3560', button: '#7a3560', 'switch-on': '#93427a', seal: '#793463' },
  },
} as const satisfies Record<string, ThemeSeed>;

/** The three colors a member chooses for the theme `own` */
export interface OwnColors {
  /** Ground and surfaces */
  ground: string;
  /** Buttons, links, switches and the seal */
  main: string;
  /** What is chosen, values and progress */
  accent: string;
}

/** Metal and coins stay gold, whatever accent a theme has */
const GOLD = { dark: '#e2b55c', light: '#8a5a12' } as const;

/** Share of a status color in the ground of its hints (`--realm-status-*-bg` in global.css) */
export const HINT_SHARE = 0.12;

/** How different two colors look, in OKLab (0.02 is just seen side by side) */
export function distance(a: string, b: string): number {
  const [[l1, c1, h1], [l2, c2, h2]] = [toLch(a), toLch(b)];
  return Math.hypot(l1 - l2, c1 * Math.cos(h1) - c2 * Math.cos(h2), c1 * Math.sin(h1) - c2 * Math.sin(h2));
}

/** Light script on the painted button, the same in every theme */
const BUTTON_INK = '#fbf4e2';
/** Castle and book on the seal, like parchment in every theme */
export const SEAL_MARK = '#f8ecd0';

/** From here on two colors are told apart where they don't stand side by side */
const APART = 0.07;
/** The first of the colors that is told apart from `others`, otherwise the one that is most so */
function clearOf(candidates: Iterable<string>, others: readonly string[]): string {
  let best = { color: '', apart: -1 };
  for (const color of candidates) {
    const apart = Math.min(...others.map((other) => distance(color, other)));
    if (apart >= APART) return color;
    if (apart > best.apart) best = { color, apart };
  }
  return best.color;
}

/** Other reds, for an accent that is red itself */
const REDS = {
  dark: [[0.803, 0.095, 0.55], toLch('#ff7a6b'), toLch('#ffc4c4')],
  light: [[0.45, 0.145, 0.53], toLch('#b8141c'), toLch('#6e1010')],
} as const satisfies Record<string, readonly Lch[]>;

export const THEME_COLOR_NAMES = [
  'ground', 'well', 'ink', 'ink-soft', 'ink-dim',
  'lamp', 'action', 'action-hover', 'edge', 'patch',
  'button', 'button-hover', 'button-pressed', 'button-ink', 'switch-on', 'switch-off', 'seal',
  'danger', 'danger-line', 'warning', 'success', 'info',
  'forest-deep', 'forest-dark', 'forest', 'forest-light', 'forest-leaf', 'forest-sprout', 'forest-mist',
  'gold-deep', 'gold-dark', 'gold', 'gold-light', 'gold-shimmer',
] as const;
export type ThemeColorName = (typeof THEME_COLOR_NAMES)[number];
export type ThemeColors = Record<ThemeColorName, string>;
export type ThemeMode = 'dark' | 'light';

/** The painted button of a main tone: light script reads on it, also where the brush lightens it, and it stands out from a dark ground */
function buttonOf(main: Lch, dark: boolean, ground: string): string {
  const color = readable(main, -0.005, [BUTTON_INK], 7.4);
  return dark ? readable([toLch(color)[0], main[1], main[2]], 0.005, [ground], 2) : color;
}

/**
 * All colors from the three of `OwnColors` (`#rrggbb`, `parseHexColor`), as
 * drawn by Iris for own colors (question 277). `picked`: the colors a built-in
 * theme brings itself instead.
 */
export function themeColors(own: OwnColors, mode: ThemeMode, picked: Partial<DarkColors> = {}): ThemeColors {
  const main = toLch(own.main);
  const [, bC, bH] = main;
  const [, gC, gH] = toLch(own.ground);
  const [aL, aC, aH] = toLch(own.accent);
  const [, metalC, metalH] = toLch(GOLD[mode]);
  const dark = mode === 'dark';
  const step = dark ? 0.01 : -0.01;
  const ground = picked.ground ?? (dark ? toHex(0.18, Math.min(gC * 0.26, 0.026), gH) : paper(0.95, Math.min(gC, 0.1) * 0.09, gH));
  const well = picked.well ?? (dark ? toHex(0.26, Math.min(gC * 0.34, 0.034), gH) : paper(0.905, Math.min(gC, 0.1) * 0.14, gH));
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
  const accent: Lch = picked.lamp ? toLch(picked.lamp) : [dark ? Math.max(aL, 0.72) : Math.min(aL, 0.5), aC, aH];
  // Red stays red, but not the red of what is chosen
  const danger = picked.danger ? status(toLch(picked.danger)) : clearOf(REDS[mode].map(status), [readable(accent, step, [ground, well], 5.2)]);
  const warning = status(dark ? [0.84, 0.125, 1.5] : [0.47, 0.11, 1.2]);
  const success = status(dark ? [0.83, 0.1, 2.78] : [0.44, 0.09, 2.75]);
  const info = status(dark ? [0.78, 0.085, 4.35] : [0.46, 0.105, 4.45]);
  const hints = [danger, warning, success, info].flatMap((color) => surfaces.map((surface) => mixHex(color, surface, HINT_SHARE)));
  /** Reads with `min` on ground and wells, with 4.5 (or `min`) on every other surface and hint */
  const on = (from: Lch, min: number): string => {
    const color = readable(from, step, [ground, well], min);
    return readable(toLch(color), step, min < 4.5 ? surfaces : [...surfaces, ...hints], Math.min(min, 4.5));
  };
  /** A color chosen by hand in place of the computed one */
  const word = (name: keyof DarkColors, computed: Lch, min: number): string => {
    const byHand = picked[name];
    return on(byHand ? toLch(byHand) : computed, min);
  };
  const lamp = on(accent, 5.2);
  /** Words that act have the main tone; close to what is chosen or to deleting, the nearest tone that is neither */
  function* actions(): Generator<string> {
    for (const lightness of dark ? [0.84, 0.9, 0.78] : [0.42, 0.36, 0.3])
      for (const share of [1, 0.6, 0.3])
        for (const turn of [0, 0.35, -0.35, 0.7, -0.7]) yield on([lightness, Math.min(bC, dark ? 0.085 : 0.12) * share, bH + turn], 5.5);
  }
  const action = picked.action ? on(toLch(picked.action), 5.5) : clearOf(actions(), [lamp, danger]);
  const [actL, actC, actH] = toLch(action);
  const button = picked.button ?? buttonOf(main, dark, ground);
  const [buttonL, buttonC, buttonH] = toLch(button);
  // A little lighter than the button in the dark, as far as its castle still shows
  const seal = picked.seal ?? (dark ? readable([Math.max(buttonL + 0.1, 0.5), bC, bH], -0.005, [SEAL_MARK], 4.1) : button);

  return {
    ground,
    well,
    ink: word('ink', dark ? [0.94, 0.022, metalH] : [0.25, Math.min(gC * 0.4, 0.04), gH], 9),
    'ink-soft': word('ink-soft', dark ? [0.82, 0.02, gH] : [0.4, Math.min(gC * 0.5, 0.045), gH], 6.5),
    'ink-dim': word('ink-dim', dark ? [0.72, 0.024, gH] : [0.47, Math.min(gC * 0.5, 0.045), gH], 4.9),
    lamp,
    action,
    'action-hover': on([dark ? Math.min(actL + 0.06, 0.96) : actL - 0.06, actC, actH], 5.5),
    edge: word('edge', [dark ? 0.6 : 0.58, Math.min(gC * 0.95, 0.1), gH], 3.2),
    patch: picked.patch ?? (dark ? toHex(0.345, Math.min(gC * 0.62, 0.075), gH) : paper(0.855, Math.min(gC * 0.38, 0.046), gH)),
    button,
    'button-hover': readable([buttonL + 0.06, buttonC, buttonH], -0.005, [BUTTON_INK], 6.3),
    'button-pressed': toHex(buttonL - 0.07, buttonC, buttonH),
    'button-ink': BUTTON_INK,
    'switch-on': picked['switch-on'] ?? seal,
    // Its light knob must stand out from it as it does from the page
    'switch-off': on([dark ? 0.5 : 0.62, Math.min(gC * 0.3, 0.03), gH], 3.1),
    seal,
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
    'gold-deep': toHex(0.39, Math.min(metalC * 0.6, 0.075), metalH),
    'gold-dark': toHex(0.53, Math.min(metalC * 0.8, 0.095), metalH),
    gold: toHex(0.72, Math.min(metalC * 0.85, 0.105), metalH),
    'gold-light': toHex(0.82, Math.min(metalC * 0.85, 0.105), metalH),
    'gold-shimmer': toHex(0.94, Math.min(metalC * 0.4, 0.05), metalH),
  };
}

/** A built-in theme in one mode */
export function seedColors(seed: ThemeSeed, mode: ThemeMode): ThemeColors {
  // Edges carry the strongest tone of the ground
  return themeColors({ ground: seed.dark.edge, main: seed.main, accent: seed[mode].lamp }, mode, seed[mode]);
}

/** The colors as custom properties of global.css (`--realm-ground`, ...) */
export const themeDeclarations = (colors: ThemeColors): string => THEME_COLOR_NAMES.map((name) => `--realm-${name}:${colors[name]}`).join(';');

/** The three colors in their one form, null when one of them is none */
function checkedOwn(own: OwnColors): OwnColors | null {
  const [ground, main, accent] = [parseHexColor(own.ground), parseHexColor(own.main), parseHexColor(own.accent)];
  return ground && main && accent ? { ground, main, accent } : null;
}

/** Both modes of a member's own colors as a style sheet; only checked colors get in */
export function ownThemeCss(own: OwnColors): string {
  const checked = checkedOwn(own);
  if (!checked) return '';
  const rule = (mode: ThemeMode, selector: string) => `${selector}{${themeDeclarations(themeColors(checked, mode))}}`;
  return (
    rule('dark', ':root[data-theme="own"],[data-theme-preview="own"]') +
    rule('light', ':root[data-mode="light"][data-theme="own"],:root[data-mode="light"] [data-theme-preview="own"]')
  );
}

/** Which chosen colors were clearly moved so that words stay readable, for a quiet hint beside the choice */
export function ownAdjusted(own: OwnColors): { main: boolean; accent: boolean } {
  const checked = checkedOwn(own);
  if (!checked) return { main: false, accent: false };
  const colors = themeColors(checked, 'dark');
  return {
    main: distance(colors.button, checked.main) > 0.15 && toLch(colors.button)[0] < toLch(checked.main)[0],
    accent: toLch(colors.lamp)[0] - toLch(checked.accent)[0] > 0.1,
  };
}
