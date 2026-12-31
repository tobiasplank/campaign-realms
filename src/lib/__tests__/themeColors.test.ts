/**
 * The computed theme colors (src/lib/themeColors.ts): readable for every pair
 * of colors a member may choose, and themes.generated.css is up to date.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { themesCss } from '../../../scripts/generate-themes';
import { HINT_SHARE, THEME_SEEDS, SEAL_MARK, contrast, distance, ownAdjusted, ownThemeCss, parseHexColor, seedColors, themeColors, type ThemeColors, type ThemeMode } from '../themeColors';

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

/** Every ground text stands on: page, wells, panels, surfaces (also under the pointer) and fields */
function surfacesOf(color: ThemeColors, mode: ThemeMode): string[] {
  const tint = mode === 'dark' ? '#fff8e8' : '#302412';
  return [color.ground, color.well, mode === 'dark' ? mix(tint, color.ground, 0.05) : mix('#fffaf0', color.ground, 0.45), ...[0.085, 0.11, 0.13].map((share) => mix(tint, color.ground, share))];
}

function expectReadable(name: string, color: ThemeColors, mode: ThemeMode) {
  const surfaces = surfacesOf(color, mode);
  const statuses = ['danger', 'warning', 'success', 'info'] as const;
  const hints = statuses.flatMap((status) => surfaces.map((surface) => mix(color[status], surface, HINT_SHARE)));
  for (const text of ['ink', 'ink-soft', 'ink-dim', 'action', 'action-hover', 'lamp'] as const) for (const under of [...surfaces, ...hints]) expect(contrast(color[text], under), `${name} ${text} on ${under}`).toBeGreaterThanOrEqual(4.5);
  for (const status of statuses) for (const under of surfaces) for (const share of [0, HINT_SHARE]) expect(contrast(color[status], mix(color[status], under, share)), `${name} ${status} on ${under} ${share}`).toBeGreaterThanOrEqual(4.5);
  for (const under of surfaces) expect(contrast(color['switch-off'], under), `${name} switch on ${under}`).toBeGreaterThanOrEqual(3);
  expect(contrast('#fffaf0', color['switch-off']), `${name} knob`).toBeGreaterThanOrEqual(3);
  for (const ground of ['button', 'button-hover', 'button-pressed'] as const) expect(contrast(color['button-ink'], color[ground]), `${name} ${ground}`).toBeGreaterThanOrEqual(4.5);
  expect(contrast('#fffaf0', color['switch-on']), `${name} knob of a switch that is on`).toBeGreaterThanOrEqual(3);
  expect(contrast(SEAL_MARK, color.seal), `${name} seal`).toBeGreaterThanOrEqual(4);
}

describe('themeColors', () => {
  it('keeps what comes and what goes readable and apart in every theme', () => {
    const css = readFileSync('src/styles/global.css', 'utf8');
    const values = (name: string) => [...css.matchAll(new RegExp(`--realm-${name}: (#[0-9a-f]{6});`, 'g'))].map((match) => match[1]);
    const [more, less] = [values('more'), values('less')];
    expect([more.length, less.length]).toEqual([2, 2]);
    MODES.forEach((mode, at) => {
      for (const [id, seed] of Object.entries(THEME_SEEDS)) for (const under of surfacesOf(seedColors(seed, mode), mode)) for (const text of [more[at], less[at]]) expect(contrast(text, under), `${id} ${mode} ${text} on ${under}`).toBeGreaterThanOrEqual(4.5);
      expect(distance(more[at], less[at]), mode).toBeGreaterThan(0.2);
    });
  });

  it('keeps the built-in themes readable', () => {
    for (const [id, seed] of Object.entries(THEME_SEEDS)) for (const mode of MODES) expectReadable(`${id} ${mode}`, seedColors(seed, mode), mode);
  });

  it('keeps any three colors readable', () => {
    const list = [...colors(200), '#000000', '#ffffff', '#ffff00', '#0000ff', '#ff0000'];
    list.forEach((base, i) => MODES.forEach((mode) => {
      const accent = list[(i * 7 + 3) % list.length];
      expectReadable(`${base} ${accent} ${mode}`, themeColors({ ground: base, main: list[(i * 11 + 5) % list.length], accent }, mode), mode);
    }));
  });
});

it('keeps what acts apart from what is chosen and from deleting', () => {
  const list = [...colors(60), '#a02020', '#b03a2e', '#e2b55c', '#808080', '#ff0000'];
  list.forEach((main, i) => MODES.forEach((mode) => {
    const color = themeColors({ ground: list[(i * 3 + 1) % list.length], main, accent: list[(i * 7 + 3) % list.length] }, mode);
    expect(distance(color.action, color.lamp), `${main} ${color.lamp} ${mode} chosen`).toBeGreaterThanOrEqual(0.06);
    expect(distance(color.action, color.danger), `${main} ${color.lamp} ${mode} deleting`).toBeGreaterThanOrEqual(0.06);
  }));
});

describe('the built-in themes', () => {
  it('keep what acts apart from what is chosen and from deleting', () => {
    for (const [id, seed] of Object.entries(THEME_SEEDS)) for (const mode of MODES) {
      const color = seedColors(seed, mode);
      expect(distance(color.action, color.lamp), `${id} ${mode} chosen`).toBeGreaterThanOrEqual(0.07);
      expect(distance(color.action, color.danger), `${id} ${mode} deleting`).toBeGreaterThanOrEqual(0.07);
    }
  });

  it('keep the colors chosen for them', () => {
    expect(seedColors(THEME_SEEDS['warm-coal'], 'dark')).toMatchObject({ ground: '#15110d', ink: '#f2eadb', lamp: '#e2b55c', action: '#eacba0', button: '#7c401c', 'switch-on': '#a65c2d', seal: '#a65c2d' });
    expect(seedColors(THEME_SEEDS['dark-wood'], 'light')).toMatchObject({ ground: '#f9edda', button: '#6b4816', seal: '#7d5617' });
  });
});

describe('own colors', () => {
  it('accepts only #rrggbb', () => {
    expect(parseHexColor('#3F6b3a')?.toLowerCase()).toBe('#3f6b3a');
    for (const bad of ['3f6b3a', '#fff', '#3f6b3a;}', 'red', '', null]) expect(parseHexColor(bad as string)).toBeNull();
  });

  it('writes a style for both modes and nothing but colors', () => {
    const css = ownThemeCss({ ground: '#3f6b3a', main: '#2f7f86', accent: '#e2b55c' });
    expect(css).toContain('data-theme="own"');
    expect(css).toContain('data-mode="light"');
    expect(css).not.toMatch(/[<]|url|NaN|undefined/);
    expect(ownThemeCss({ ground: '#3f6b3a', main: 'red;}', accent: '#e2b55c' })).toBe('');
  });

  it('says when a color had to give way', () => {
    expect(ownAdjusted({ ground: '#7a3b5e', main: '#ecd23c', accent: '#7fc3a0' })).toEqual({ main: true, accent: false });
    expect(ownAdjusted({ ground: '#4a5560', main: '#2f7f86', accent: '#202040' })).toEqual({ main: false, accent: true });
  });
});

it('themes.generated.css is what "pnpm themes" writes', () => {
  expect(readFileSync(new URL('../../styles/themes.generated.css', import.meta.url), 'utf8')).toBe(themesCss());
});
