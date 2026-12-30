/** Names of figures cover neither figures nor each other, and stay whole at the edge of the screen */
import { describe, expect, it } from 'vitest';
import { nameSpots, type NamedFigure } from '../look';
import { shortNames } from '../token';

const screen = { width: 400, height: 600 };
const figure = (key: string, x: number, y: number, more: Partial<NamedFigure> = {}): NamedFigure => ({ key, x, y, width: 40, name: { width: 80, height: 22 }, asked: false, ...more });

describe('nameSpots', () => {
  it('shows every name where figures stand apart', () => {
    const spots = nameSpots([figure('a', 100, 100), figure('b', 300, 100)], screen);
    expect([...spots.values()]).toEqual([
      { shown: true, above: false, shift: 0 },
      { shown: true, above: false, shift: 0 },
    ]);
  });

  it('hides a name that would cover a figure or another name', () => {
    expect(nameSpots([figure('a', 100, 100), figure('b', 100, 140)], screen).get('a')?.shown).toBe(false);
    const beside = nameSpots([figure('a', 100, 100), figure('b', 150, 100)], screen);
    expect([beside.get('a')?.shown, beside.get('b')?.shown]).toEqual([true, false]);
  });

  it('puts the asked one first, above its figure when there is no room below', () => {
    const beside = nameSpots([figure('a', 100, 100), figure('b', 150, 100, { asked: true })], screen);
    expect([beside.get('a')?.shown, beside.get('b')?.shown]).toEqual([false, true]);
    expect(nameSpots([figure('a', 100, 100, { asked: true }), figure('b', 100, 140)], screen).get('a')).toEqual({ shown: true, above: true, shift: 0 });
    const between = [figure('a', 100, 100, { asked: true }), figure('b', 100, 140), figure('c', 100, 60)];
    expect(nameSpots(between, screen).get('a')).toEqual({ shown: true, above: false, shift: 0 });
  });

  it('moves a name inwards at the edge, but not that of a figure outside', () => {
    expect(nameSpots([figure('a', 10, 100)], screen).get('a')?.shift).toBe(34);
    expect(nameSpots([figure('a', 395, 100)], screen).get('a')?.shift).toBe(-39);
    expect(nameSpots([figure('a', -30, 100)], screen).get('a')?.shift).toBe(0);
  });

  it('leaves out the name of a figure that is mostly out of sight', () => {
    expect(nameSpots([figure('a', -5, 100)], screen).get('a')?.shown).toBe(false);
    expect(nameSpots([figure('a', 5, 100)], screen).get('a')?.shown).toBe(true);
  });

  it('leaves small figures without a name until they are asked for', () => {
    expect(nameSpots([figure('a', 100, 100, { width: 20 })], screen).get('a')?.shown).toBe(false);
    expect(nameSpots([figure('a', 100, 100, { width: 20, asked: true })], screen).get('a')?.shown).toBe(true);
  });
});

describe('shortNames', () => {
  const named = (key: string, name: string, kind: 'character' | 'npc' = 'character') => ({ key, name, kind });
  it('takes the first name of characters only', () => {
    expect([...shortNames([named('a', 'Mira Eschenfeld'), named('b', 'Hauptmann Odo', 'npc'), named('c', '')])]).toEqual([['a', 'Mira']]);
  });

  it('keeps the whole name where two share the first one', () => {
    expect([...shortNames([named('a', 'Mira Eschenfeld'), named('b', 'Mira Holt'), named('c', 'Siv')])]).toEqual([['a', 'Mira Eschenfeld'], ['b', 'Mira Holt'], ['c', 'Siv']]);
  });
});
