/**
 * The seal's colors of a theme as plain values, for files outside a page
 * (scripts/generate-brand.ts), which know no custom properties. Mixed as the
 * tokens `--brand-seal-*` in global.css. Dark mode's values, as a tab has no
 * mode of ours.
 */
import { THEME_SEEDS, themeColors } from '../themeColors.ts';
import type { SealTone } from './seal.ts';

export type BuiltInTheme = keyof typeof THEME_SEEDS;
export const DEFAULT_THEME: BuiltInTheme = 'deep-forest';
/** Themes with a symbol of their own; a member's own colors show the default one */
export const SEAL_THEMES: readonly string[] = Object.keys(THEME_SEEDS);

/** `share` percent of the first color, the rest of the second, as `color-mix(in srgb, ...)` */
const mix = (first: string, share: number, second: string): string =>
  `#${[1, 3, 5].map((at) => Math.round((parseInt(first.slice(at, at + 2), 16) * share + parseInt(second.slice(at, at + 2), 16) * (100 - share)) / 100).toString(16).padStart(2, '0')).join('')}`;

export function themeSeal(theme: BuiltInTheme): Record<SealTone, string> {
  const { base, accent } = THEME_SEEDS[theme];
  const colors = themeColors(base, accent, 'dark');
  return {
    wax: mix(colors['forest-light'], 65, colors.forest),
    shade: mix(colors.forest, 55, colors['forest-deep']),
    shine: mix(colors['forest-leaf'], 85, colors['forest-light']),
    mark: '#f8ecd0',
  };
}
