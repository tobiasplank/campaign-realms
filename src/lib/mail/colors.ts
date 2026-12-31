/**
 * The colors of a mail: those of the theme and mode the reader's account
 * stores, own colors included, otherwise of the default theme
 * (src/lib/themeColors.ts). Many mail programs know no `prefers-color-scheme`
 * and darken a light mail themselves, which turns parchment into mustard and
 * lets lines disappear; a dark one they leave alone. So whoever follows the
 * device gets the dark colors as inline values and the light ones where the
 * program asks for them. Who chose the light mode gets it inline, on paler
 * grounds that also look well when a program darkens them.
 */
import { DEFAULT_APPEARANCE, LEGACY_THEMES, type AppearanceSettings, type ColorModeSetting } from '../appearance';
import type { SealTheme } from '../brand/colors';
import { readUserPreferences } from '../preferences';
import { mixHex, seedColors, themeColors, THEME_SEEDS, type OwnColors, type ThemeColors, type ThemeMode } from '../themeColors';

export const MAIL_COLOR_NAMES = ['ground', 'card', 'code', 'ink', 'soft', 'line', 'action', 'button'] as const;
export type MailColorName = (typeof MAIL_COLOR_NAMES)[number];
export type MailColors = Record<MailColorName, string>;
/** Grounds a mail program may darken itself */
export const PALE_NAMES = ['ground', 'card', 'code'] as const satisfies readonly MailColorName[];
export type PaleGrounds = Record<(typeof PALE_NAMES)[number], string>;
/** Script on the button, the same in every theme */
export const MAIL_BUTTON_INK = '#fbf4e2';

/** The colors of one theme: `light` where the program asks for them, with the grounds of `pale` where they stand inline */
export interface MailPalette {
  dark: MailColors;
  light: MailColors;
  pale: PaleGrounds;
}

export interface MailLook extends MailPalette {
  mode: ColorModeSetting;
  /** Wax of the seal, one that reads in both modes: that of the dark one */
  wax: string;
}

/** Most saturation (HSL) such a ground keeps: darkened by a mail program it becomes a warm grey */
const PALE = 0.2;
function pale(hex: string): string {
  const channels = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
  const [low, high] = [Math.min(...channels), Math.max(...channels)];
  const middle = (low + high) / 2;
  const share = Math.min(1, (PALE * 2 * Math.min(middle, 255 - middle)) / Math.max(1, high - low));
  return `#${channels.map((c) => Math.round(middle + (c - middle) * share).toString(16).padStart(2, '0')).join('')}`;
}

/** Mail programs know no transparency: surfaces are mixed as global.css does */
function mailColors(colors: ThemeColors, mode: ThemeMode): MailColors {
  const dark = mode === 'dark';
  const surface = (share: number) => mixHex(dark ? '#fff8e8' : '#302412', colors.ground, share);
  return {
    ground: colors.ground,
    card: surface(0.07),
    code: surface(0.13),
    ink: colors.ink,
    soft: colors['ink-soft'],
    line: colors.lamp,
    action: colors.action,
    button: colors.button,
  };
}

const palette = (colorsOf: (mode: ThemeMode) => ThemeColors): MailPalette => {
  const light = mailColors(colorsOf('light'), 'light');
  return { dark: mailColors(colorsOf('dark'), 'dark'), light, pale: { ground: pale(light.ground), card: pale(light.card), code: pale(light.code) } };
};
export const themeMailColors = (theme: SealTheme): MailPalette => palette((mode) => seedColors(THEME_SEEDS[theme], mode));

type Own = Pick<AppearanceSettings, 'ownBase' | 'ownMain' | 'ownAccent'>;
const ownColors = ({ ownBase, ownMain, ownAccent }: Own): OwnColors => ({ ground: ownBase, main: ownMain, accent: ownAccent });
/** Of a member's own colors; the sign-in service's templates can't compute them, so the account keeps them (api/user/appearance.ts) */
export const ownMailColors = (own: Own): MailPalette => palette((mode) => themeColors(ownColors(own), mode));

/** The look of mails to an account (its metadata); without a stored choice, or without an account, the default theme */
export function mailLook(metadata: unknown): MailLook {
  const chosen = { ...DEFAULT_APPEARANCE, ...readUserPreferences(metadata).appearance };
  const { theme, colorMode: mode } = chosen;
  if (theme === 'own') return { mode, ...ownMailColors(chosen), wax: themeColors(ownColors(chosen), 'dark').seal };
  return { mode, ...themeMailColors(theme), wax: THEME_SEEDS[theme].dark.seal };
}

/** Every stored name of a built-in theme, today's and earlier ones */
export const storedNames = (theme: SealTheme): string[] => [theme, ...Object.keys(LEGACY_THEMES).filter((name) => LEGACY_THEMES[name] === theme)];
