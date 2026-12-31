/**
 * The seal's colors of a theme as plain values, for files outside a page
 * (scripts/generate-brand.ts), which know no custom properties: the same
 * mixes as `--brand-seal-*` in global.css. Dark mode's values, as a tab has no
 * mode of ours.
 */
import { parseHexColor, SEAL_MARK, THEME_SEEDS } from '../themeColors.ts';
import { smallSeal, type SealTone } from './seal.ts';

export type SealTheme = keyof typeof THEME_SEEDS;
export const SEAL_THEMES = Object.keys(THEME_SEEDS) as SealTheme[];
export const DEFAULT_THEME: SealTheme = 'warm-coal';

const mix = (first: string, share: number, second: string): string =>
  `#${[1, 3, 5].map((at) => Math.round(parseInt(first.slice(at, at + 2), 16) * share + parseInt(second.slice(at, at + 2), 16) * (1 - share)).toString(16).padStart(2, '0')).join('')}`;

/** The four tones of a seal in one wax (`#rrggbb`) */
export const sealTones = (wax: string): Record<SealTone, string> => ({ wax, shade: mix(wax, 0.52, '#0d0b08'), shine: mix(wax, 0.68, '#fff3dc'), mark: SEAL_MARK });

export const themeSeal = (theme: SealTheme): Record<SealTone, string> => sealTones(THEME_SEEDS[theme].dark.seal);

/** The tab's symbol for own colors, which no file has: `wax` is their `seal` (themeColors), and only `#rrggbb` gets in */
export function ownTabIcon(wax: string): string {
  const color = parseHexColor(wax) ?? THEME_SEEDS[DEFAULT_THEME].dark.seal;
  return `data:image/svg+xml,${encodeURIComponent(smallSeal(sealTones(color)))}`;
}
