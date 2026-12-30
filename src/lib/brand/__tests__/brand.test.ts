/** The files of the logo outside the pages: up to date with the drawing and the theme colors */
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { DEFAULT_APPEARANCE, THEMES } from '../../appearance';
import { isStaticPath } from '../../staticPaths';
import { DEFAULT_THEME, ownTabIcon, SEAL_THEMES, themeSeal } from '../colors';
import { sealBody, SMALL_SEAL, tabIconPath } from '../seal';

const luminance = (color: string): number => {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16) / 255).map((part) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

describe('the logo outside the pages', () => {
  it('has a tab symbol for every theme', () => {
    expect([...SEAL_THEMES, 'own']).toEqual([...THEMES]);
    expect(DEFAULT_THEME).toBe(DEFAULT_APPEARANCE.theme);
  });

  it.each(SEAL_THEMES)('has the tab symbol of %s as `pnpm brand` writes it', (theme) => {
    expect(isStaticPath(tabIconPath(theme))).toBe(true);
    expect(readFileSync(`public${tabIconPath(theme)}`, 'utf8')).toContain(sealBody(SMALL_SEAL, themeSeal(theme)));
  });

  it.each(SEAL_THEMES)('stands out from the wax in %s', (theme) => {
    const { wax, mark } = themeSeal(theme);
    expect((luminance(mark) + 0.05) / (luminance(wax) + 0.05)).toBeGreaterThan(3);
  });

  it('draws the tab symbol of own colors, from a color only', () => {
    expect(decodeURIComponent(ownTabIcon('#2f7f86'))).toContain('fill="#2f7f86"');
    expect(ownTabIcon('"/><script>')).toBe(ownTabIcon(themeSeal(DEFAULT_THEME).wax));
  });

  it('names files that exist in the size it says', async () => {
    const { icons } = JSON.parse(readFileSync('public/app.webmanifest', 'utf8')) as { icons: { src: string; sizes: string }[] };
    expect(icons).not.toHaveLength(0);
    for (const { src, sizes } of [...icons, { src: '/apple-touch-icon.png', sizes: '180x180' }]) {
      const { width, height } = await sharp(`public${src}`).metadata();
      expect([isStaticPath(src), `${width}x${height}`]).toEqual([true, sizes]);
    }
    expect(existsSync('public/favicon.ico')).toBe(true);
  });
});
