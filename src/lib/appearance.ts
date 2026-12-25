/**
 * Appearance settings: single source of truth for themes, color mode (dark,
 * light, system), typography, ambient glow, density and motion preferences.
 *
 * Used by the document layout (SSR attributes), the appearance API endpoint
 * and the appearance settings tab (client). Every setting maps to a cookie /
 * localStorage key and a data attribute on <html>; global.css reacts to the
 * attributes, so no component needs to know about the active choice.
 */
import type { AstroCookies } from 'astro';
import type { IconName } from './icons/registry.generated';
import { isObject } from './validate';

export const THEMES = ['deep-forest', 'ancient-gold', 'midnight-realm', 'amethyst-sanctum'] as const;
export type RealmTheme = (typeof THEMES)[number];

/** Dark (default), light, or following the device; `data-mode` on <html> holds the resolved one */
export const COLOR_MODES = ['dark', 'light', 'system'] as const;
export type ColorModeSetting = (typeof COLOR_MODES)[number];

export const AMBIENT_GLOWS = ['rich', 'subtle', 'none'] as const;
export type AmbientGlowSetting = (typeof AMBIENT_GLOWS)[number];

export const HEADING_FONTS = ['alegreya', 'serif', 'cinzel', 'garamond', 'inter'] as const;
export type HeadingFontSetting = (typeof HEADING_FONTS)[number];

export const BODY_FONTS = ['system', 'inter'] as const;
export type BodyFontSetting = (typeof BODY_FONTS)[number];

/** Bar of the campaign menu on phones: often used areas first (counted in the browser, src/lib/campaign/menuUse.ts) or always the same order */
export const MENU_ORDERS = ['used', 'fixed'] as const;
export type MenuOrder = (typeof MENU_ORDERS)[number];

/** Pictures of items, spells and monsters (src/lib/ui/pictures.ts); `device` follows the device's data saver */
export const PICTURE_CHOICES = ['device', 'always', 'never'] as const;
export type PictureChoice = (typeof PICTURE_CHOICES)[number];

export const DENSITIES = ['comfortable', 'compact'] as const;
export type DensitySetting = (typeof DENSITIES)[number];

/**
 * Frame sets: the marks of dividers, list rules, textures and initials, and
 * the `classic` large frame (`data-frame` on <html>, global.css reacts).
 * `schlicht` turns every ornament off. Each theme has a default set; a choice is kept per
 * theme, so switching back to a theme brings back the set chosen for it.
 */
export const FRAME_SETS = ['ranken', 'gold', 'spiegel', 'kristall', 'zirkel', 'schlicht'] as const;
export type FrameSet = (typeof FRAME_SETS)[number];

export const DEFAULT_FRAMES: Record<RealmTheme, FrameSet> = {
  'deep-forest': 'ranken',
  'ancient-gold': 'gold',
  'midnight-realm': 'spiegel',
  'amethyst-sanctum': 'kristall',
};

/** The frame set per theme, stored as `theme:set` pairs for themes off their default */
export type FrameChoices = Partial<Record<RealmTheme, FrameSet>>;

/** Reads stored frame choices ("midnight-realm:zirkel|deep-forest:schlicht", cookie-safe); invalid pairs are dropped */
export function parseFrames(raw: string): FrameChoices {
  const choices: FrameChoices = {};
  for (const pair of raw.split('|')) {
    const [theme, set] = pair.split(':');
    if ((THEMES as readonly string[]).includes(theme) && (FRAME_SETS as readonly string[]).includes(set)) {
      choices[theme as RealmTheme] = set as FrameSet;
    }
  }
  return choices;
}

/** The canonical stored form: themes in their fixed order, defaults left out */
export function serializeFrames(choices: FrameChoices): string {
  return THEMES.filter((theme) => choices[theme] && choices[theme] !== DEFAULT_FRAMES[theme])
    .map((theme) => `${theme}:${choices[theme]}`)
    .join('|');
}

/** The frame set in force for a theme */
export const frameFor = (theme: RealmTheme, frames: string): FrameSet => parseFrames(frames)[theme] ?? DEFAULT_FRAMES[theme];

/** Stores `set` for `theme`, keeping the other themes' choices */
export const withFrame = (frames: string, theme: RealmTheme, set: FrameSet): string => serializeFrames({ ...parseFrames(frames), [theme]: set });

/**
 * Drawings of the small frames: cards and lists carry one of them
 * (`data-small-frame` on <html>, scripts/frames/drawings.mjs), `plain` none.
 * A choice is kept per theme, like the frame sets, and does not depend on
 * them; without one the drawing follows the frame set (plan
 * 20261221_plan_next_stage/02_interface_polish.md, 2.1).
 */
export const SMALL_FRAMES = ['vines', 'moss', 'twigs', 'cracks', 'gilding', 'grain', 'frost', 'ripples', 'constellation', 'shards', 'marble', 'splinters', 'compass', 'plain'] as const;
export type SmallFrame = (typeof SMALL_FRAMES)[number];

export const DEFAULT_SMALL_FRAMES: Record<FrameSet, SmallFrame> = {
  ranken: 'vines',
  gold: 'cracks',
  spiegel: 'constellation',
  kristall: 'splinters',
  zirkel: 'compass',
  schlicht: 'plain',
};

/** The three drawings made for each theme; every drawing works with every theme */
export const THEME_SMALL_FRAMES: Record<RealmTheme, readonly SmallFrame[]> = {
  'deep-forest': ['vines', 'moss', 'twigs'],
  'ancient-gold': ['cracks', 'gilding', 'grain'],
  'midnight-realm': ['frost', 'ripples', 'constellation'],
  'amethyst-sanctum': ['shards', 'marble', 'splinters'],
};

export type SmallFrameChoices = Partial<Record<RealmTheme, SmallFrame>>;

/** Reads stored choices ("deep-forest:moss|ancient-gold:plain", cookie-safe); invalid pairs are dropped */
export function parseSmallFrames(raw: string): SmallFrameChoices {
  const choices: SmallFrameChoices = {};
  for (const pair of raw.split('|')) {
    const [theme, drawing] = pair.split(':');
    const known = THEMES.find((id) => id === theme);
    const small = SMALL_FRAMES.find((id) => id === drawing);
    if (known && small) choices[known] = small;
  }
  return choices;
}

/** The canonical stored form: themes in their fixed order; choices only, because the default follows the frame set */
export const serializeSmallFrames = (choices: SmallFrameChoices): string =>
  THEMES.filter((theme) => choices[theme])
    .map((theme) => `${theme}:${choices[theme]}`)
    .join('|');

/** The drawing in force for a theme with the frame set `set` */
export const smallFrameFor = (theme: RealmTheme, smallFrames: string, set: FrameSet): SmallFrame => parseSmallFrames(smallFrames)[theme] ?? DEFAULT_SMALL_FRAMES[set];

/** Stores `drawing` for `theme`, keeping the other themes' choices */
export const withSmallFrame = (smallFrames: string, theme: RealmTheme, drawing: SmallFrame): string => serializeSmallFrames({ ...parseSmallFrames(smallFrames), [theme]: drawing });

/**
 * Large frames (campaign banner, head of the character sheet): the small
 * drawings grown (`data-large-frame` on <html>, scripts/frames/large.mjs),
 * `plain` none, `classic` the frame of the active set. Kept per theme;
 * without a choice the large frame follows the small one (plan
 * 20261221_plan_next_stage/04_audit_speed_and_structure.md, FB-7).
 */
export const LARGE_FRAMES = [...SMALL_FRAMES, 'classic'] as const;
export type LargeFrame = (typeof LARGE_FRAMES)[number];

export type LargeFrameChoices = Partial<Record<RealmTheme, LargeFrame>>;

/** Reads stored choices ("deep-forest:moss|ancient-gold:classic", cookie-safe); invalid pairs are dropped */
export function parseLargeFrames(raw: string): LargeFrameChoices {
  const choices: LargeFrameChoices = {};
  for (const pair of raw.split('|')) {
    const [theme, drawing] = pair.split(':');
    const known = THEMES.find((id) => id === theme);
    const large = LARGE_FRAMES.find((id) => id === drawing);
    if (known && large) choices[known] = large;
  }
  return choices;
}

/** The canonical stored form: themes in their fixed order; choices only, because the default follows the small frame */
export const serializeLargeFrames = (choices: LargeFrameChoices): string =>
  THEMES.filter((theme) => choices[theme])
    .map((theme) => `${theme}:${choices[theme]}`)
    .join('|');

/** The large frame in force for a theme whose cards carry the drawing `small` */
export const largeFrameFor = (theme: RealmTheme, largeFrames: string, small: SmallFrame): LargeFrame => parseLargeFrames(largeFrames)[theme] ?? small;

/** Stores `drawing` for `theme`, keeping the other themes' choices */
export const withLargeFrame = (largeFrames: string, theme: RealmTheme, drawing: LargeFrame): string => serializeLargeFrames({ ...parseLargeFrames(largeFrames), [theme]: drawing });

export interface AppearanceSettings {
  theme: RealmTheme;
  colorMode: ColorModeSetting;
  ambientGlow: AmbientGlowSetting;
  headingFont: HeadingFontSetting;
  bodyFont: BodyFontSetting;
  density: DensitySetting;
  reducedMotion: boolean;
  pictures: PictureChoice;
  menuOrder: MenuOrder;
  /** Frame set per theme (`serializeFrames`); the empty string keeps every theme's default */
  frames: string;
  /** Drawing of the small frames per theme (`serializeSmallFrames`); the empty string follows the frame set */
  smallFrames: string;
  /** Large frame per theme (`serializeLargeFrames`); the empty string follows the small frame */
  largeFrames: string;
}

export type AppearanceKey = keyof AppearanceSettings;

/**
 * Defaults for a new visitor: the color mode follows the device; the server
 * and devices that report no preference get dark (`resolvedMode`).
 */
export const DEFAULT_APPEARANCE: AppearanceSettings = {
  theme: 'deep-forest',
  colorMode: 'system',
  ambientGlow: 'rich',
  headingFont: 'alegreya',
  bodyFont: 'inter',
  density: 'comfortable',
  reducedMotion: false,
  pictures: 'device',
  menuOrder: 'used',
  frames: '',
  smallFrames: '',
  largeFrames: '',
};

/** Cookie / localStorage key and <html> data attribute for each setting. */
export const APPEARANCE_FIELDS: Record<AppearanceKey, { storageKey: string; attribute: string }> = {
  theme: { storageKey: 'realm-theme', attribute: 'data-theme' },
  colorMode: { storageKey: 'realm-color-mode', attribute: 'data-color-mode' },
  ambientGlow: { storageKey: 'realm-ambient', attribute: 'data-ambient-glow' },
  headingFont: { storageKey: 'realm-font', attribute: 'data-heading-font' },
  bodyFont: { storageKey: 'realm-body-font', attribute: 'data-body-font' },
  density: { storageKey: 'realm-density', attribute: 'data-density' },
  reducedMotion: { storageKey: 'realm-reduced-motion', attribute: 'data-reduced-motion' },
  pictures: { storageKey: 'realm-pictures', attribute: 'data-pictures' },
  menuOrder: { storageKey: 'realm-menu-order', attribute: 'data-menu-order' },
  frames: { storageKey: 'realm-frames', attribute: 'data-frames' },
  smallFrames: { storageKey: 'realm-small-frames', attribute: 'data-small-frames' },
  largeFrames: { storageKey: 'realm-large-frames', attribute: 'data-large-frames' },
};

/** Cookie lifetime for persisted appearance choices: one year. */
export const APPEARANCE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/** Values stored by earlier versions, mapped to their current equivalent. */
const LEGACY_HEADING_FONTS: Record<string, HeadingFontSetting> = {
  sans: 'inter',
};

/** The red Crimson Dungeon theme was replaced by the violet Amethyst Sanctum. */
const LEGACY_THEMES: Record<string, RealmTheme> = {
  'crimson-dungeon': 'amethyst-sanctum',
};

const ALLOWED_VALUES: Record<Exclude<AppearanceKey, 'reducedMotion' | 'frames' | 'smallFrames' | 'largeFrames'>, readonly string[]> = {
  theme: THEMES,
  colorMode: COLOR_MODES,
  ambientGlow: AMBIENT_GLOWS,
  headingFont: HEADING_FONTS,
  bodyFont: BODY_FONTS,
  density: DENSITIES,
  pictures: PICTURE_CHOICES,
  menuOrder: MENU_ORDERS,
};

function parseValue<K extends AppearanceKey>(key: K, raw: unknown): AppearanceSettings[K] | undefined {
  if (key === 'reducedMotion') {
    if (raw === true || raw === 'true') return true as AppearanceSettings[K];
    if (raw === false || raw === 'false') return false as AppearanceSettings[K];
    return undefined;
  }
  if (typeof raw !== 'string') return undefined;
  if (key === 'frames') return serializeFrames(parseFrames(raw)) as AppearanceSettings[K];
  if (key === 'smallFrames') return serializeSmallFrames(parseSmallFrames(raw)) as AppearanceSettings[K];
  if (key === 'largeFrames') return serializeLargeFrames(parseLargeFrames(raw)) as AppearanceSettings[K];
  const value =
    key === 'headingFont'
      ? (LEGACY_HEADING_FONTS[raw] ?? raw)
      : key === 'theme'
        ? (LEGACY_THEMES[raw] ?? raw)
      : key === 'bodyFont' && raw === 'garamond'
        ? 'system'
        : raw;
  return ALLOWED_VALUES[key as Exclude<AppearanceKey, 'reducedMotion' | 'frames' | 'smallFrames' | 'largeFrames'>].includes(value)
    ? (value as AppearanceSettings[K])
    : undefined;
}

/** Returns the first valid candidate per setting, falling back to the default. */
function pickSettings(sources: Array<Partial<Record<AppearanceKey, unknown>>>): AppearanceSettings {
  const result = { ...DEFAULT_APPEARANCE };
  for (const key of Object.keys(DEFAULT_APPEARANCE) as AppearanceKey[]) {
    for (const source of sources) {
      const value = parseValue(key, source[key]);
      if (value !== undefined) {
        (result as Record<AppearanceKey, unknown>)[key] = value;
        break;
      }
    }
  }
  return result;
}

/** Validates untrusted input (e.g. a request body); invalid values fall back to defaults. */
export function normalizeAppearance(input: unknown): AppearanceSettings {
  return pickSettings([isObject(input) ? input : {}]);
}

/** The valid settings of untrusted input, without defaults (a stored profile may hold only some) */
export function partialAppearance(input: unknown): Partial<AppearanceSettings> {
  if (!isObject(input)) return {};
  const result: Partial<Record<AppearanceKey, unknown>> = {};
  for (const key of Object.keys(DEFAULT_APPEARANCE) as AppearanceKey[]) {
    const value = parseValue(key, input[key]);
    if (value !== undefined) result[key] = value;
  }
  return result as Partial<AppearanceSettings>;
}

function readCookies(cookies: AstroCookies): Partial<Record<AppearanceKey, unknown>> {
  const values: Partial<Record<AppearanceKey, unknown>> = {};
  for (const [key, field] of Object.entries(APPEARANCE_FIELDS) as [AppearanceKey, { storageKey: string }][]) {
    values[key] = cookies.get(field.storageKey)?.value;
  }
  return values;
}

/**
 * Resolves the active appearance for a request.
 * Precedence: the account's stored choice (the same on every device) >
 * cookie (latest choice on this device, for visitors and settings the
 * account never stored) > default.
 */
export function resolveAppearance(cookies: AstroCookies, stored: Partial<AppearanceSettings> = {}): AppearanceSettings {
  return pickSettings([stored, readCookies(cookies)]);
}

/**
 * The color mode in force: 'system' follows the device (`prefersLight`;
 * the server doesn't know it and renders dark, the head script corrects it
 * before paint).
 */
export const resolvedMode = (mode: ColorModeSetting, prefersLight = false): 'dark' | 'light' => (mode === 'light' || (mode === 'system' && prefersLight) ? 'light' : 'dark');

/**
 * Data attributes for the <html> element, plus the resolved ones global.css
 * reacts to: `data-mode` (color mode), `data-frame` (the theme's frame set),
 * `data-small-frame` (the drawing of cards and lists) and `data-large-frame`
 * (the frame of the campaign banner and the sheet's head).
 */
export function appearanceToAttributes(appearance: AppearanceSettings): Record<string, string> {
  const attributes: Record<string, string> = {};
  for (const [key, field] of Object.entries(APPEARANCE_FIELDS) as [AppearanceKey, { attribute: string }][]) {
    attributes[field.attribute] = String(appearance[key]);
  }
  attributes['data-mode'] = resolvedMode(appearance.colorMode);
  const frame = frameFor(appearance.theme, appearance.frames);
  attributes['data-frame'] = frame;
  const small = smallFrameFor(appearance.theme, appearance.smallFrames, frame);
  attributes['data-small-frame'] = small;
  attributes['data-large-frame'] = largeFrameFor(appearance.theme, appearance.largeFrames, small);
  return attributes;
}

// -----------------------------------------------------------------------------
// Option catalogs for the settings UI (labels come from i18n)
// -----------------------------------------------------------------------------

export interface ThemeOption {
  id: RealmTheme;
  icon: IconName;
  /** i18n key prefix below settings.appearance, e.g. "themeDeepForest" */
  i18nKey: string;
}

export const THEME_OPTIONS: ThemeOption[] = [
  { id: 'deep-forest', icon: 'trees', i18nKey: 'themeDeepForest' },
  { id: 'ancient-gold', icon: 'coins', i18nKey: 'themeAncientGold' },
  { id: 'midnight-realm', icon: 'moon-star', i18nKey: 'themeMidnightRealm' },
  { id: 'amethyst-sanctum', icon: 'wand', i18nKey: 'themeAmethystSanctum' },
];

/** Theme tokens shown as color swatches in the theme picker. */
export const THEME_SWATCH_TOKENS = [
  '--realm-bg-canvas',
  '--realm-bg-card',
  '--realm-forest',
  '--realm-forest-sprout',
  '--realm-gold',
] as const;

export interface FontOption<T extends string> {
  id: T;
  /** CSS custom property holding the font stack (defined in global.css) */
  familyToken: string;
  /** i18n key below settings.appearance */
  i18nKey: string;
}

export const HEADING_FONT_OPTIONS: FontOption<HeadingFontSetting>[] = [
  { id: 'alegreya', familyToken: '--realm-font-family-alegreya', i18nKey: 'fontAlegreya' },
  { id: 'serif', familyToken: '--realm-font-family-serif', i18nKey: 'fontSerif' },
  { id: 'garamond', familyToken: '--realm-font-family-garamond', i18nKey: 'fontGaramond' },
  { id: 'cinzel', familyToken: '--realm-font-family-cinzel', i18nKey: 'fontCinzel' },
  { id: 'inter', familyToken: '--realm-font-family-inter', i18nKey: 'fontInter' },
];

export interface FrameOption {
  id: FrameSet;
  /** i18n key below settings.appearance, e.g. "frameRanken" */
  i18nKey: string;
}

export const FRAME_OPTIONS: FrameOption[] = FRAME_SETS.map((id) => ({ id, i18nKey: `frame${id[0].toUpperCase()}${id.slice(1)}` }));

export interface SmallFrameOption {
  id: SmallFrame;
  /** i18n key below settings.appearance, e.g. "smallFrameVines" */
  i18nKey: string;
}

export const SMALL_FRAME_OPTIONS: SmallFrameOption[] = SMALL_FRAMES.map((id) => ({ id, i18nKey: `smallFrame${id[0].toUpperCase()}${id.slice(1)}` }));

export interface LargeFrameOption {
  id: LargeFrame;
  /** i18n key below settings.appearance: the small drawing's name, or "largeFrameClassic" */
  i18nKey: string;
}

export const CLASSIC_FRAME_OPTION: LargeFrameOption = { id: 'classic', i18nKey: 'largeFrameClassic' };

export const BODY_FONT_OPTIONS: FontOption<BodyFontSetting>[] = [
  { id: 'inter', familyToken: '--realm-font-family-inter', i18nKey: 'fontInter' },
  { id: 'system', familyToken: '--realm-font-family-system', i18nKey: 'fontSystem' },
];
