/** The tones offered for own colors */
import { expect, it } from 'vitest';
import { en } from '../../../i18n/en';
import { DEFAULT_APPEARANCE } from '../../appearance';
import { contrast, parseHexColor, themeColors } from '../../themeColors';
import { OWN_PARTS, OWN_SWATCHES, startingColors } from '../ownSwatches';

it('are eight real colors each, all with a name', () => {
  const names = { ground: en.settings.colors.grounds, main: en.settings.colors.mains, accent: en.settings.colors.accents };
  for (const part of OWN_PARTS) {
    expect(OWN_SWATCHES[part].map(([name]) => name)).toEqual(Object.keys(names[part]));
    for (const [, color] of OWN_SWATCHES[part]) expect(parseHexColor(color)).toBe(color);
  }
});

it('stay readable in every mixture, by night and by day', () => {
  for (const [, ground] of OWN_SWATCHES.ground)
    for (const [, main] of OWN_SWATCHES.main)
      for (const [, accent] of OWN_SWATCHES.accent)
        for (const mode of ['dark', 'light'] as const) {
          const colors = themeColors({ ground, main, accent }, mode);
          expect(Math.min(contrast(colors.lamp, colors.ground), contrast(colors.action, colors.ground), contrast(colors['button-ink'], colors.button))).toBeGreaterThanOrEqual(4.5);
        }
});

it('start with the first ones until somebody mixed their own', () => {
  expect(startingColors(DEFAULT_APPEARANCE)).toEqual({ ground: '#6e5a45', main: '#a65c2d', accent: '#e2b55c' });
  expect(startingColors({ ...DEFAULT_APPEARANCE, ownMain: '#2f7f86' }).main).toBe('#2f7f86');
  expect(startingColors({ ...DEFAULT_APPEARANCE, theme: 'own' }).ground).toBe(DEFAULT_APPEARANCE.ownBase);
});
