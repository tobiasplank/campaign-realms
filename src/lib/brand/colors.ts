/**
 * The seal's colors of a theme as plain values, read from the text of
 * global.css: files outside a page (scripts/generate-brand.ts) know no custom
 * properties. Knows what the tokens `--brand-seal-*` are written with: hex
 * colors, `var()` and `color-mix(in srgb, A p%, B)`. Dark mode's values, as a
 * tab has no mode of ours.
 */
import type { SealTone } from './seal.ts';

export const DEFAULT_THEME = 'deep-forest';
const hex = (color: readonly number[]): string => `#${color.map((part) => Math.round(part).toString(16).padStart(2, '0')).join('')}`;

export const themesOf = (css: string): string[] => [DEFAULT_THEME, ...Array.from(css.matchAll(/^ {2}:root\[data-theme="([a-z-]+)"\],$/gm), ([, theme]) => theme)];

/** The first value of a token in the block of a theme; the default theme's block stands first in the file */
function tokenIn(css: string, theme: string, name: string): string | undefined {
  const start = theme === DEFAULT_THEME ? 0 : css.indexOf(`:root[data-theme="${theme}"],`);
  if (start < 0) throw new Error(`global.css has no theme ${theme}`);
  const block = css.slice(start, css.indexOf('\n  }', start));
  return new RegExp(`^\\s*${name}:\\s*([^;]+);`, 'm').exec(block)?.[1];
}

function resolve(css: string, theme: string, value: string): number[] {
  if (/^#[0-9a-f]{6}$/i.test(value)) return [1, 3, 5].map((at) => parseInt(value.slice(at, at + 2), 16));
  const token = /^var\((--[a-z-]+)\)$/.exec(value)?.[1];
  if (token) {
    const found = tokenIn(css, theme, token) ?? tokenIn(css, DEFAULT_THEME, token);
    if (!found) throw new Error(`global.css has no ${token}`);
    return resolve(css, theme, found);
  }
  const [, first, share, second] = /^color-mix\(in srgb, (\S+) (\d+)%, (\S+)\)$/.exec(value) ?? [];
  if (!second) throw new Error(`Unknown color ${value}`);
  const [a, b] = [resolve(css, theme, first), resolve(css, theme, second)];
  return a.map((part, index) => (part * Number(share) + b[index] * (100 - Number(share))) / 100);
}

export function themeSeal(css: string, theme: string): Record<SealTone, string> {
  const color = (tone: SealTone) => hex(resolve(css, theme, `var(--brand-seal-${tone})`));
  return { wax: color('wax'), shade: color('shade'), shine: color('shine'), mark: color('mark') };
}
