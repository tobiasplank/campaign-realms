/** The strokes behind the portrait stand for class and background */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import backgrounds from '../../../../data/srd/5.2.1/backgrounds.json';
import classes from '../../../../data/srd/5.2.1/classes.json';
import { contrast, distance, seedColors, THEME_SEEDS, toHex, type ThemeMode } from '../../../../lib/themeColors';
import { BACKGROUND_STROKES, CLASS_STROKES, strokesOf } from '../strokes';

const css = readFileSync(new URL('../../../../styles/level-up.late.css', import.meta.url), 'utf8');
const colorsOf = (mode: ThemeMode) => {
  const start = css.indexOf(mode === 'light' ? ':root[data-mode="light"] .realm-level-done {' : '.realm-level-done {\n  --stroke');
  const found = [...css.slice(start, css.indexOf('}', start)).matchAll(/--stroke-(class|background)-(\w+): oklch\(([\d.]+) ([\d.]+) (\d+)\)/g)];
  return found.map(([, kind, name, l, c, h]) => ({ kind, name, color: toHex(Number(l), Number(c), (Number(h) * Math.PI) / 180) }));
};
const own = (n: number, revision = 1) => `campaign:0190a000-0000-7000-8000-${String(n).padStart(12, '0')}@${revision}`;

describe('the strokes of a character', () => {
  it('belong to the first class and the background, gold without', () => {
    expect(strokesOf({ class: 'srd:class:druid', background: 'srd:background:sage' })).toEqual(['var(--stroke-class-druid)', 'var(--stroke-background-sage)']);
    expect(strokesOf({ class: null, background: null })).toEqual([null, null]);
  });

  it('know every class and background of the SRD', () => {
    expect(CLASS_STROKES).toEqual(expect.arrayContaining(classes.map(({ slug }) => slug)));
    expect(BACKGROUND_STROKES).toEqual(expect.arrayContaining(backgrounds.map(({ slug }) => slug)));
  });

  it('stay the same for own content, also after a change of it, and use all colors', () => {
    const of = (n: number, revision?: number) => strokesOf({ class: own(n, revision), background: own(n, revision) });
    expect(of(7, 12)).toEqual(of(7));
    const many = Array.from({ length: 300 }, (_, n) => of(n));
    expect([new Set(many.map(([first]) => first)).size, new Set(many.map(([, second]) => second)).size]).toEqual([CLASS_STROKES.length, BACKGROUND_STROKES.length]);
  });
});

describe.each(['dark', 'light'] as const)('the colors of the strokes, %s', (mode) => {
  const colors = colorsOf(mode);
  const of = (kind: string) => colors.filter((entry) => entry.kind === kind);

  it('are there for every name', () => {
    expect(of('class').map(({ name }) => name)).toEqual([...CLASS_STROKES]);
    expect(of('background').map(({ name }) => name)).toEqual([...BACKGROUND_STROKES]);
  });

  it('stand out from the ground of every theme', () => {
    for (const [theme, seed] of Object.entries(THEME_SEEDS)) {
      const { ground } = seedColors(seed, mode);
      expect([theme, colors.filter(({ color }) => contrast(color, ground) < 3).map(({ name }) => name)]).toEqual([theme, []]);
    }
  });

  it('differ within a pair and among classes', () => {
    const near: string[] = [];
    for (const a of of('class')) {
      for (const b of of('background')) if (contrast(a.color, b.color) < 1.4 || distance(a.color, b.color) < 0.12) near.push(`${a.name} ${b.name} ${contrast(a.color, b.color).toFixed(2)}`);
      for (const b of of('class')) if (a.name < b.name && distance(a.color, b.color) < 0.04) near.push(`${a.name} ${b.name} ${distance(a.color, b.color).toFixed(3)}`);
    }
    expect(near).toEqual([]);
  });
});
