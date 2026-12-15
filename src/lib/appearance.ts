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

export const HEADING_FONTS = ['serif', 'cinzel', 'garamond', 'inter'] as const;
export type HeadingFontSetting = (typeof HEADING_FONTS)[number];

export const BODY_FONTS = ['system', 'inter'] as const;
export type BodyFontSetting = (typeof BODY_FONTS)[number];

export const DENSITIES = ['comfortable', 'compact'] as const;
export type DensitySetting = (typeof DENSITIES)[number];

export interface AppearanceSettings {
  theme: RealmTheme;
  colorMode: ColorModeSetting;
  ambientGlow: AmbientGlowSetting;
  headingFont: HeadingFontSetting;
  bodyFont: BodyFontSetting;
  density: DensitySetting;
  reducedMotion: boolean;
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
  headingFont: 'serif',
  bodyFont: 'system',
  density: 'comfortable',
  reducedMotion: false,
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

const ALLOWED_VALUES: Record<Exclude<AppearanceKey, 'reducedMotion'>, readonly string[]> = {
  theme: THEMES,
  colorMode: COLOR_MODES,
  ambientGlow: AMBIENT_GLOWS,
  headingFont: HEADING_FONTS,
  bodyFont: BODY_FONTS,
  density: DENSITIES,
};

function parseValue<K extends AppearanceKey>(key: K, raw: unknown): AppearanceSettings[K] | undefined {
  if (key === 'reducedMotion') {
    if (raw === true || raw === 'true') return true as AppearanceSettings[K];
    if (raw === false || raw === 'false') return false as AppearanceSettings[K];
    return undefined;
  }
  if (typeof raw !== 'string') return undefined;
  const value =
    key === 'headingFont'
      ? (LEGACY_HEADING_FONTS[raw] ?? raw)
      : key === 'theme'
        ? (LEGACY_THEMES[raw] ?? raw)
      : key === 'bodyFont' && raw === 'garamond'
        ? 'system'
        : raw;
  return ALLOWED_VALUES[key as Exclude<AppearanceKey, 'reducedMotion'>].includes(value)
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

/** Data attributes for the <html> element, plus `data-mode` (the resolved color mode global.css reacts to). */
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
  { id: 'serif', familyToken: '--realm-font-family-serif', i18nKey: 'fontSerif' },
  { id: 'garamond', familyToken: '--realm-font-family-garamond', i18nKey: 'fontGaramond' },
  { id: 'cinzel', familyToken: '--realm-font-family-cinzel', i18nKey: 'fontCinzel' },
  { id: 'inter', familyToken: '--realm-font-family-inter', i18nKey: 'fontInter' },
];

export const BODY_FONT_OPTIONS: FontOption<BodyFontSetting>[] = [
  { id: 'system', familyToken: '--realm-font-family-system', i18nKey: 'fontSystem' },
  { id: 'inter', familyToken: '--realm-font-family-inter', i18nKey: 'fontInter' },
];
