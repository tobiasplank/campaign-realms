/**
 * Appearance settings: single source of truth for themes and own
 * colors, color mode (dark, light, system), typography, density and motion.
 *
 * Used by the document layout (SSR attributes), the appearance API endpoint
 * and the appearance settings tab (client). Every setting maps to a cookie /
 * localStorage key and a data attribute on <html>; global.css reacts to the
 * attributes, so no component needs to know about the active choice.
 */
import type { AstroCookies } from 'astro';
import type { IconName } from './icons/registry.generated';
import { parseHexColor, THEME_SEEDS } from './themeColors';
import { isObject } from './validate';

/** `own` takes its colors from `ownBase`, `ownMain` and `ownAccent`, the others from THEME_SEEDS (src/lib/themeColors.ts) */
export const THEMES = ['warm-coal', 'green-forest', 'raven-black', 'dark-wood', 'night-blue', 'plum', 'own'] as const;
export type RealmTheme = (typeof THEMES)[number];

/** Dark (default), light, or following the device; `data-mode` on <html> holds the resolved one */
export const COLOR_MODES = ['dark', 'light', 'system'] as const;
export type ColorModeSetting = (typeof COLOR_MODES)[number];

/** Two pairs of fonts: `book` (EB Garamond with Alegreya Sans) and `plain` (Inter) */
export const FONT_PAIRS = ['book', 'plain'] as const;
export type FontPair = (typeof FONT_PAIRS)[number];

/** Bar of the campaign menu on phones: often used areas first (counted in the browser, src/lib/campaign/menuUse.ts) or always the same order */
export const MENU_ORDERS = ['used', 'fixed'] as const;
export type MenuOrder = (typeof MENU_ORDERS)[number];

/** Pictures of items, spells and monsters (src/lib/ui/pictures.ts); `device` follows the device's data saver */
export const PICTURE_CHOICES = ['device', 'always', 'never'] as const;
export type PictureChoice = (typeof PICTURE_CHOICES)[number];

export const DENSITIES = ['comfortable', 'compact'] as const;
export type DensitySetting = (typeof DENSITIES)[number];

export interface AppearanceSettings {
  theme: RealmTheme;
  colorMode: ColorModeSetting;
  /** The colors of the theme `own` (`#rrggbb`), kept while another theme is chosen: ground, buttons and seal, what is chosen */
  ownBase: string;
  ownMain: string;
  ownAccent: string;
  fonts: FontPair;
  density: DensitySetting;
  reducedMotion: boolean;
  pictures: PictureChoice;
  menuOrder: MenuOrder;
}

export type AppearanceKey = keyof AppearanceSettings;

/**
 * Defaults for a new visitor: the color mode follows the device; the server
 * and devices that report no preference get dark (`resolvedMode`).
 */
export const DEFAULT_APPEARANCE: AppearanceSettings = {
  theme: 'warm-coal',
  colorMode: 'system',
  ownBase: THEME_SEEDS['warm-coal'].dark.edge,
  ownMain: THEME_SEEDS['warm-coal'].main,
  ownAccent: THEME_SEEDS['warm-coal'].dark.lamp,
  fonts: 'book',
  density: 'comfortable',
  reducedMotion: false,
  pictures: 'device',
  menuOrder: 'used',
};

/** Cookie / localStorage key and <html> data attribute for each setting. */
export const APPEARANCE_FIELDS: Record<AppearanceKey, { storageKey: string; attribute: string }> = {
  theme: { storageKey: 'realm-theme', attribute: 'data-theme' },
  colorMode: { storageKey: 'realm-color-mode', attribute: 'data-color-mode' },
  ownBase: { storageKey: 'realm-own-base', attribute: 'data-own-base' },
  ownMain: { storageKey: 'realm-own-main', attribute: 'data-own-main' },
  ownAccent: { storageKey: 'realm-own-accent', attribute: 'data-own-accent' },
  fonts: { storageKey: 'realm-fonts', attribute: 'data-fonts' },
  density: { storageKey: 'realm-density', attribute: 'data-density' },
  reducedMotion: { storageKey: 'realm-reduced-motion', attribute: 'data-reduced-motion' },
  pictures: { storageKey: 'realm-pictures', attribute: 'data-pictures' },
  menuOrder: { storageKey: 'realm-menu-order', attribute: 'data-menu-order' },
};

/** Cookie lifetime for persisted appearance choices: one year. */
export const APPEARANCE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/**
 * Settings of earlier versions: the frames, the lighting and the single fonts
 * went with the redesign. Pages from before still send them, nothing reads them.
 */
export const PAST_APPEARANCE_KEYS = ['ambientGlow', 'headingFont', 'bodyFont', 'frames', 'smallFrames', 'largeFrames'] as const;

/**
 * Themes of before and the one each became.
 * `deep-forest` was the default until Warm Charcoal: every change of any setting
 * stored it along, so it is no choice and gives way to the new default. Who
 * picks the green look again stores `green-forest`.
 */
export const LEGACY_THEMES: Readonly<Record<string, RealmTheme>> = {
  'deep-forest': 'warm-coal',
  'crimson-dungeon': 'plum',
  'ancient-gold': 'dark-wood',
  'midnight-realm': 'night-blue',
  'amethyst-sanctum': 'plum',
};

const OWN_COLOR_KEYS = ['ownBase', 'ownMain', 'ownAccent'] as const;
type OwnColorKey = (typeof OWN_COLOR_KEYS)[number];
type ListedKey = Exclude<AppearanceKey, 'reducedMotion' | OwnColorKey>;
const isOwnColor = (key: AppearanceKey): key is OwnColorKey => (OWN_COLOR_KEYS as readonly AppearanceKey[]).includes(key);

const ALLOWED_VALUES: Record<ListedKey, readonly string[]> = {
  theme: THEMES,
  colorMode: COLOR_MODES,
  fonts: FONT_PAIRS,
  density: DENSITIES,
  pictures: PICTURE_CHOICES,
  menuOrder: MENU_ORDERS,
};

/** Who had chosen the plain headings before fonts became pairs keeps a plain look */
const PLAIN_HEADINGS = ['inter', 'sans'];
const HEADING_COOKIE = 'realm-font';
/** Own colors were two at first: the ground then colored buttons and seal, too */
const formerMain = (source: Partial<Record<AppearanceKey, unknown>>): unknown => source.ownMain ?? source.ownBase;
const formerFonts = (headingFont: unknown): FontPair | undefined => (typeof headingFont === 'string' && PLAIN_HEADINGS.includes(headingFont) ? 'plain' : undefined);

function parseValue<K extends AppearanceKey>(key: K, raw: unknown): AppearanceSettings[K] | undefined {
  if (key === 'reducedMotion') {
    if (raw === true || raw === 'true') return true as AppearanceSettings[K];
    if (raw === false || raw === 'false') return false as AppearanceSettings[K];
    return undefined;
  }
  if (typeof raw !== 'string') return undefined;
  if (isOwnColor(key)) return (parseHexColor(raw) ?? undefined) as AppearanceSettings[K] | undefined;
  const value = key === 'theme' ? (LEGACY_THEMES[raw] ?? raw) : raw;
  return ALLOWED_VALUES[key as ListedKey].includes(value)
    ? (value as AppearanceSettings[K])
    : undefined;
}

/** Returns the first valid candidate per setting, falling back to the default. */
function pickSettings(given: Array<Partial<Record<AppearanceKey, unknown>>>): AppearanceSettings {
  const sources = given.map((source) => ({ ...source, ownMain: formerMain(source) }));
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
    const value = parseValue(key, key === 'ownMain' ? formerMain(input) : input[key]);
    if (value !== undefined) result[key] = value;
  }
  const plain = result.fonts === undefined ? formerFonts(input.headingFont) : undefined;
  if (plain) result.fonts = plain;
  return result as Partial<AppearanceSettings>;
}

function readCookies(cookies: AstroCookies): Partial<Record<AppearanceKey, unknown>> {
  const values: Partial<Record<AppearanceKey, unknown>> = {};
  for (const [key, field] of Object.entries(APPEARANCE_FIELDS) as [AppearanceKey, { storageKey: string }][]) {
    values[key] = cookies.get(field.storageKey)?.value;
  }
  values.fonts ??= formerFonts(cookies.get(HEADING_COOKIE)?.value);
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

/** Data attributes for the <html> element, plus `data-mode`, the resolved color mode global.css reacts to */
export function appearanceToAttributes(appearance: AppearanceSettings): Record<string, string> {
  const attributes: Record<string, string> = {};
  for (const [key, field] of Object.entries(APPEARANCE_FIELDS) as [AppearanceKey, { attribute: string }][]) {
    attributes[field.attribute] = String(appearance[key]);
  }
  attributes['data-mode'] = resolvedMode(appearance.colorMode);
  return attributes;
}

// -----------------------------------------------------------------------------
// Option catalogs for the settings UI (labels come from i18n)
// -----------------------------------------------------------------------------

export interface ThemeOption {
  id: Exclude<RealmTheme, 'own'>;
  icon: IconName;
  /** i18n key prefix below settings.appearance, e.g. "themeForestGreen" */
  i18nKey: string;
}

export const THEME_OPTIONS: ThemeOption[] = [
  { id: 'warm-coal', icon: 'flame', i18nKey: 'themeWarmCharcoal' },
  { id: 'green-forest', icon: 'trees', i18nKey: 'themeForestGreen' },
  { id: 'raven-black', icon: 'shield', i18nKey: 'themeRavenBlack' },
  { id: 'dark-wood', icon: 'home', i18nKey: 'themeDarkWood' },
  { id: 'night-blue', icon: 'moon-star', i18nKey: 'themeNightBlue' },
  { id: 'plum', icon: 'wand', i18nKey: 'themePlum' },
];

/** Theme tokens shown as color swatches in the theme picker */
export const THEME_SWATCH_TOKENS = ['--realm-ground', '--realm-patch', '--realm-button', '--realm-action', '--realm-lamp'] as const;

export interface FontOption {
  id: FontPair;
  /** CSS custom property holding the font of the headings (global.css) */
  familyToken: string;
  /** i18n key below settings.appearance */
  i18nKey: string;
}

export const FONT_OPTIONS: FontOption[] = [
  { id: 'book', familyToken: '--realm-font-family-garamond', i18nKey: 'fontBook' },
  { id: 'plain', familyToken: '--realm-font-family-inter', i18nKey: 'fontPlain' },
];
