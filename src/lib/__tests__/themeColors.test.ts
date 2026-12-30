/**
 * The computed theme colors (src/lib/themeColors.ts): readable for every pair
 * of colors a member may choose, and themes.generated.css is up to date.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { themesCss } from '../../../scripts/generate-themes';
import { HINT_SHARE, THEME_SEEDS, contrast, distance, ownThemeCss, parseHexColor, themeColors, type ThemeMode } from '../themeColors';

const MODES: readonly ThemeMode[] = ['dark', 'light'];

/** Colors from a fixed sequence, so a failure comes back the same */
function* colors(count: number): Generator<string> {
  let state = 4711;
  for (let i = 0; i < count; i += 1) {
    state = (state * 48271) % 2147483647;
    yield `#${(state % 0x1000000).toString(16).padStart(6, '0')}`;
  }
}

const mix = (over: string, under: string, share: number): string =>
  `#${[1, 3, 5].map((i) => Math.round(parseInt(over.slice(i, i + 2), 16) * share + parseInt(under.slice(i, i + 2), 16) * (1 - share)).toString(16).padStart(2, '0')).join('')}`;

function expectReadable(base: string, accent: string, mode: ThemeMode) {
  const color = themeColors(base, accent, mode);
  const name = `${base} ${accent} ${mode}`;
  // Every ground text stands on: page, wells, panels, surfaces (also under the pointer), fields and the hints upon them
  const tint = mode === 'dark' ? '#fff8e8' : '#302412';
  const surfaces = [color.ground, color.well, mode === 'dark' ? mix(tint, color.ground, 0.05) : mix('#fffaf0', color.ground, 0.45), ...[0.085, 0.11, 0.13].map((share) => mix(tint, color.ground, share))];
  const statuses = ['danger', 'warning', 'success', 'info'] as const;
  const hints = statuses.flatMap((status) => surfaces.map((surface) => mix(color[status], surface, HINT_SHARE)));
  for (const text of ['ink', 'ink-soft', 'ink-dim', 'action', 'action-hover', 'lamp'] as const) for (const under of [...surfaces, ...hints]) expect(contrast(color[text], under), `${name} ${text} on ${under}`).toBeGreaterThanOrEqual(4.5);
  for (const status of statuses) for (const under of surfaces) for (const share of [0, HINT_SHARE]) expect(contrast(color[status], mix(color[status], under, share)), `${name} ${status} on ${under} ${share}`).toBeGreaterThanOrEqual(4.5);
  for (const under of surfaces) expect(contrast(color['switch-off'], under), `${name} switch on ${under}`).toBeGreaterThanOrEqual(3);
  expect(contrast('#fffaf0', color['switch-off']), `${name} knob`).toBeGreaterThanOrEqual(3);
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

it('keeps what acts apart from what is chosen and from deleting', () => {
  const seeds = [...Object.values(THEME_SEEDS), { base: '#a02020', accent: '#e2b55c', accentLight: '#8a5a12' }, { base: '#b03a2e', accent: '#b4cbf2', accentLight: '#3f5f96' }];
  for (const seed of seeds) {
    for (const mode of MODES) {
      const color = themeColors(seed.base, mode === 'light' ? seed.accentLight : seed.accent, mode);
      expect(distance(color.action, color.lamp), `${seed.base} ${mode} chosen`).toBeGreaterThanOrEqual(0.06);
      expect(distance(color.action, color.danger), `${seed.base} ${mode} deleting`).toBeGreaterThanOrEqual(0.07);
    }
  }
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
