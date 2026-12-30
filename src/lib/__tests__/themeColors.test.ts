/**
 * The computed theme colors (src/lib/themeColors.ts): readable for every pair
 * of colors a member may choose, and themes.generated.css is up to date.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { themesCss } from '../../../scripts/generate-themes';
import { THEME_SEEDS, contrast, ownThemeCss, parseHexColor, themeColors, type ThemeMode } from '../themeColors';

const MODES: readonly ThemeMode[] = ['dark', 'light'];

/** Colors from a fixed sequence, so a failure comes back the same */
function* colors(count: number): Generator<string> {
  let state = 4711;
  for (let i = 0; i < count; i += 1) {
    state = (state * 48271) % 2147483647;
    yield `#${(state % 0x1000000).toString(16).padStart(6, '0')}`;
  }
}

function expectReadable(base: string, accent: string, mode: ThemeMode) {
  const color = themeColors(base, accent, mode);
  const name = `${base} ${accent} ${mode}`;
  for (const text of ['ink', 'ink-soft', 'ink-dim', 'action', 'action-hover', 'lamp', 'danger'] as const) expect(contrast(color[text], color.ground), `${name} ${text}`).toBeGreaterThanOrEqual(4.5);
  for (const ground of ['button', 'button-hover', 'button-pressed'] as const) expect(contrast(color['button-ink'], color[ground]), `${name} ${ground}`).toBeGreaterThanOrEqual(4.5);
}

describe('themeColors', () => {
  it('keeps the built-in themes readable', () => {
    for (const seed of Object.values(THEME_SEEDS)) for (const mode of MODES) expectReadable(seed.base, mode === 'light' ? seed.accentLight : seed.accent, mode);
  });

  it('keeps any two colors readable', () => {
    const list = [...colors(200), '#000000', '#ffffff', '#ffff00', '#0000ff', '#ff0000'];
    list.forEach((base, i) => MODES.forEach((mode) => expectReadable(base, list[(i * 7 + 3) % list.length], mode)));
  });
});

describe('own colors', () => {
  it('accepts only #rrggbb', () => {
    expect(parseHexColor('#3F6b3a')?.toLowerCase()).toBe('#3f6b3a');
    for (const bad of ['3f6b3a', '#fff', '#3f6b3a;}', 'red', '', null]) expect(parseHexColor(bad as string)).toBeNull();
  });

  it('writes a style for both modes and nothing but colors', () => {
    const css = ownThemeCss('#3f6b3a', '#e2b55c');
    expect(css).toContain('data-theme="own"');
    expect(css).toContain('data-mode="light"');
    expect(css).not.toMatch(/[<]|url|NaN|undefined/);
  });
});

it('themes.generated.css is what "pnpm themes" writes', () => {
  expect(readFileSync(new URL('../../styles/themes.generated.css', import.meta.url), 'utf8')).toBe(themesCss());
});
