/**
 * The tones the settings offer for own colors (pages/settings/colors.astro):
 * eight for each of the three colors of the theme `own`. Every other tone can
 * be typed or picked; src/lib/themeColors.ts makes all of them readable.
 */
import { DEFAULT_APPEARANCE, type AppearanceSettings } from '../appearance';
import type { OwnColors } from '../themeColors';

export const OWN_SWATCHES = {
  ground: [
    ['umber', '#6e5a45'], ['green', '#3f6b3a'], ['slate', '#4a5560'], ['wood', '#8f5a2a'],
    ['blue', '#3b5b8f'], ['plum', '#7a3b5e'], ['teal', '#2f6f77'], ['red', '#8a3b2e'],
  ],
  main: [
    ['copper', '#a65c2d'], ['green', '#2f7a58'], ['slate', '#5b6b78'], ['yellow', '#ecd23c'],
    ['blue', '#2f5fb3'], ['plum', '#93427a'], ['teal', '#2f7f86'], ['red', '#b03a30'],
  ],
  accent: [
    ['gold', '#e2b55c'], ['orange', '#e08a4a'], ['red', '#e0705c'], ['pink', '#d888a8'],
    ['lilac', '#b79ce0'], ['blue', '#7eb6e2'], ['mint', '#7fc3a0'], ['grey', '#cfcabb'],
  ],
} as const satisfies Record<keyof OwnColors, readonly (readonly [string, string])[]>;

export type OwnPart = keyof OwnColors;
export const OWN_PARTS = ['ground', 'main', 'accent'] as const satisfies readonly OwnPart[];

/** Where the mixer starts: the colors mixed before, otherwise the first tone of each color */
export function startingColors({ theme, ownBase, ownMain, ownAccent }: Pick<AppearanceSettings, 'theme' | 'ownBase' | 'ownMain' | 'ownAccent'>): OwnColors {
  const untouched = theme !== 'own' && ownBase === DEFAULT_APPEARANCE.ownBase && ownMain === DEFAULT_APPEARANCE.ownMain && ownAccent === DEFAULT_APPEARANCE.ownAccent;
  return untouched ? { ground: OWN_SWATCHES.ground[0][1], main: OWN_SWATCHES.main[0][1], accent: OWN_SWATCHES.accent[0][1] } : { ground: ownBase, main: ownMain, accent: ownAccent };
}
