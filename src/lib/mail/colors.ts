/**
 * The colors of a mail: those of the theme and mode the reader's account
 * stores, own colors included, otherwise of the default theme
 * (src/lib/themeColors.ts). Many mail programs know no `prefers-color-scheme`
 * and darken a light mail themselves, which turns parchment into mustard and
 * lets lines disappear; a dark one they leave alone. So every mail is dark
 * from the start, and light only where the program asks for it: whether it
 * shows light or dark is the program's to know, also for whoever chose the
 * light mode for our pages. Who chose the dark one gets nothing else.
 */
import { DEFAULT_APPEARANCE, LEGACY_THEMES, type AppearanceSettings } from '../appearance';
import type { SealTheme } from '../brand/colors';
import { readUserPreferences } from '../preferences';
import { contrast, mixHex, seedColors, themeColors, THEME_SEEDS, toHex, toLch, type OwnColors, type ThemeColors, type ThemeMode } from '../themeColors';

export const MAIL_COLOR_NAMES = ['ground', 'card', 'edge', 'code', 'ink', 'soft', 'line', 'action', 'button'] as const;
export type MailColorName = (typeof MAIL_COLOR_NAMES)[number];
export type MailColors = Record<MailColorName, string>;
/** Script on the button, the same in every theme */
export const MAIL_BUTTON_INK = '#fbf4e2';

/** The colors of one theme: `dark` stands inline, `light` where the program asks for it */
export interface MailPalette {
  dark: MailColors;
  light: MailColors;
}

export interface MailLook extends MailPalette {
  /** Never light, not even where the program asks for it */
  alwaysDark: boolean;
  /** Wax of the seal, one that reads in both modes: that of the dark one */
  wax: string;
}

/** What a program makes of a color when it turns all of them around: light becomes dark, the tone stays */
export function turned(hex: string): string {
  const channels = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
  const sum = Math.min(...channels) + Math.max(...channels);
  return `#${channels.map((c) => (255 - sum + c).toString(16).padStart(2, '0')).join('')}`;
}
/** Reads on the ground, also with a hair to spare for rounding, as it is and turned around */
const reads = (color: string, ground: string): boolean => contrast(color, ground) >= 4.55 && contrast(turned(color), turned(ground)) >= 4.55;

/** Lighter in small steps, the tone kept: from the color to white */
function* lighter(color: string): Generator<string> {
  const [from, chroma, hue] = toLch(color);
  yield color;
  for (let l = from + 0.005; l < 1; l += 0.005) yield toHex(l, chroma, hue);
}

/** As bright as its script allows: it stands out from the dark surface and stays a strong tone when turned around */
function brightButton(button: string): string {
  let color = button;
  for (const next of lighter(button)) {
    if (!reads(MAIL_BUTTON_INK, next)) break;
    color = next;
  }
  return color;
}

/** The first tone of a link that reads on the lightest of the dark surfaces */
function readableLink(action: string, surface: string): string {
  for (const color of lighter(action)) if (reads(color, surface)) return color;
  return action;
}

/** Mail programs know no transparency: surfaces are mixed as global.css does */
function mailColors(colors: ThemeColors, mode: ThemeMode): MailColors {
  const dark = mode === 'dark';
  const surface = (share: number) => mixHex(dark ? '#fff8e8' : '#302412', colors.ground, share);
  return {
    ground: colors.ground,
    card: surface(0.1),
    edge: surface(0.28),
    code: surface(0.17),
    ink: colors.ink,
    soft: colors['ink-soft'],
    line: colors.lamp,
    action: dark ? readableLink(colors.action, surface(0.17)) : colors.action,
    button: dark ? brightButton(colors.button) : colors.button,
  };
}

const palette = (colorsOf: (mode: ThemeMode) => ThemeColors): MailPalette => ({ dark: mailColors(colorsOf('dark'), 'dark'), light: mailColors(colorsOf('light'), 'light') });
export const themeMailColors = (theme: SealTheme): MailPalette => palette((mode) => seedColors(THEME_SEEDS[theme], mode));

type Own = Pick<AppearanceSettings, 'ownBase' | 'ownMain' | 'ownAccent'>;
const ownColors = ({ ownBase, ownMain, ownAccent }: Own): OwnColors => ({ ground: ownBase, main: ownMain, accent: ownAccent });
/** Of a member's own colors; the sign-in service's templates can't compute them, so the account keeps them (api/user/appearance.ts) */
export const ownMailColors = (own: Own): MailPalette => palette((mode) => themeColors(ownColors(own), mode));

/** The look of mails to an account (its metadata); without a stored choice, or without an account, the default theme */
export function mailLook(metadata: unknown): MailLook {
  const chosen = { ...DEFAULT_APPEARANCE, ...readUserPreferences(metadata).appearance };
  const { theme } = chosen;
  const alwaysDark = chosen.colorMode === 'dark';
  if (theme === 'own') return { alwaysDark, ...ownMailColors(chosen), wax: themeColors(ownColors(chosen), 'dark').seal };
  return { alwaysDark, ...themeMailColors(theme), wax: THEME_SEEDS[theme].dark.seal };
}

/** Every stored name of a built-in theme, today's and earlier ones */
export const storedNames = (theme: SealTheme): string[] => [theme, ...Object.keys(LEGACY_THEMES).filter((name) => LEGACY_THEMES[name] === theme)];
