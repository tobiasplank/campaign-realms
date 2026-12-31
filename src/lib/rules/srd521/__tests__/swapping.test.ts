import { describe, expect, it } from 'vitest';
import { allowsPicks, replacePick, swapCount, swapPlaces, takeBack } from '../swapping';

const start = ['a', 'b', 'c'];
const place = (value: string, before: string | null = null, added = false) => ({ value, before, added });

describe('swapping picks one for one', () => {
  it('shows what replaced what, in the place of what went', () => {
    expect(swapPlaces(start, start)).toEqual(start.map((value) => place(value)));
    expect(swapPlaces(start, ['a', 'x', 'c'])).toEqual([place('a'), place('x', 'b'), place('c')]);
    // Chosen anew: still instead of the first one
    expect(swapPlaces(start, replacePick(['a', 'x', 'c'], 'x', 'y'))[1]).toEqual(place('y', 'b'));
    // The stored order says nothing more: every new one still stands for one that went
    expect(swapPlaces(start, ['c', 'a', 'x'])).toEqual([place('a'), place('x', 'b'), place('c')]);
  });

  it('knows a place that was free', () => {
    expect(swapPlaces(start, [...start, 'x'])).toEqual([...start.map((value) => place(value)), place('x', null, true)]);
    expect(swapPlaces([], ['x'])).toEqual([place('x', null, true)]);
  });

  it('counts swaps, never what fills a free place', () => {
    expect(swapCount(start, ['a', 'x', 'c', 'y'])).toBe(1);
    expect(allowsPicks(start, ['a', 'x', 'c', 'y'], 4, 1)).toBe(true);
    // A free place is no reason for a second swap
    expect(allowsPicks(start, ['x', 'y', 'c'], 4, 1)).toBe(false);
    expect(allowsPicks(start, ['x', 'y', 'c'], 3, null)).toBe(true);
    expect(allowsPicks(start, [...start, 'x'], 3, null)).toBe(false);
  });

  it('goes on when a pick that went comes back for another one', () => {
    // b by x, then c by b
    const picks = replacePick(replacePick(start, 'b', 'x'), 'c', 'b');
    expect(picks).toEqual(['a', 'x', 'b']);
    expect(swapPlaces(start, picks)).toEqual([place('a'), place('b'), place('x', 'c')]);
  });

  it('takes one change back and leaves the others', () => {
    const picks = ['x', 'b', 'y', 'z'];
    const places = swapPlaces(start, picks);
    expect(takeBack(picks, places[0])).toEqual(['a', 'b', 'y', 'z']);
    expect(takeBack(picks, places[3])).toEqual(['x', 'b', 'y']);
  });

  it('comes back to the start from any row of changes, never past the limit', () => {
    let seed = 11;
    const below = (count: number) => (seed = (seed * 48271) % 2147483647) % count;
    const options = ['a', 'b', 'c', 'd', 'e', 'f'];
    for (let run = 0; run < 300; run += 1) {
      const limit = [null, 1, 2][below(3)];
      let picks = [...start];
      for (let step = 0; step < 8; step += 1) {
        const open = options.filter((value) => !picks.includes(value));
        const add = open[below(open.length)];
        const next = picks.length < 4 && below(3) === 0 ? [...picks, add] : replacePick(picks, picks[below(picks.length)], add);
        if (allowsPicks(start, next, 4, limit)) picks = next;
        const places = swapPlaces(start, picks);
        expect(places.map(({ value }) => value).sort()).toEqual([...picks].sort());
        if (limit !== null) expect(swapCount(start, picks)).toBeLessThanOrEqual(limit);
      }
      for (let left = 0; left < 9; left += 1) {
        const changed = swapPlaces(start, picks).find(({ before, added }) => before !== null || added);
        if (changed) picks = takeBack(picks, changed);
      }
      expect([...picks].sort()).toEqual(start);
    }
  });
});
