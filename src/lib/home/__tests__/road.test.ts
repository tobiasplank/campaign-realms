import { describe, expect, it } from 'vitest';
import { deckle, listPlan, roadPlan, ROW_MAX, rowPoints, smoothPath } from '../road';
import { ROAD_DONE, ROAD_NOW, ROAD_PLANNED } from '../roadmap';

describe('the way of the roadmap', () => {
  it('spreads the steps of a row evenly, in both directions', () => {
    expect(rowPoints(3, 50, 10, 90).map(([x]) => x)).toEqual([10, 50, 90]);
    expect(rowPoints(3, 50, 90, 10).map(([x]) => x)).toEqual([90, 50, 10]);
    expect(rowPoints(1, 50, 10, 90).map(([x]) => x)).toEqual([50]);
    expect(rowPoints(0, 50, 10, 90)).toEqual([]);
  });

  it('leads the curve through every point', () => {
    expect(smoothPath([])).toBe('');
    expect(smoothPath([[1, 2]])).toBe('M1 2');
    expect(smoothPath([[0, 0], [10, 5], [20, 0]])).toMatch(/^M0 0C.* 10 5C.* 20 0$/);
    // A short stretch after a long one never runs past its end and back
    expect(smoothPath([[50, 0], [11, 0], [5, 0], [3, 6]])).toContain(' 11 0C8.6 0 ');
  });

  it('ends the walked part where we are and goes on from there, inside the parchment', () => {
    for (const steps of [{ done: ROAD_DONE.length, now: ROAD_NOW.length, planned: ROAD_PLANNED.length }, { done: 20, now: 7, planned: 13 }]) {
      const plan = roadPlan(steps);
      expect(plan.walked.endsWith(plan.here.join(' '))).toBe(true);
      expect(plan.ahead.startsWith(`M${plan.here.join(' ')}`)).toBe(true);
      expect([plan.done.length, plan.now.length, plan.planned.length]).toEqual([steps.done, steps.now, steps.planned]);
      for (const [x, y] of [...plan.done, ...plan.now, ...plan.planned]) {
        expect(x).toBeGreaterThan(5);
        expect(x).toBeLessThan(95);
        expect(y).toBeGreaterThan(5);
        expect(y).toBeLessThan(plan.height - 5);
      }
    }
  });

  it('never sets more than six steps beside each other, and keeps the newest row full', () => {
    const { done, planned } = roadPlan({ done: 9, now: 1, planned: 8 });
    const rows = (points: readonly (readonly [number, number])[]) => points.reduce<number[][]>((all, [x, y], i) => {
      const before = points[i - 1];
      if (before && y - before[1] < 5) all.at(-1)?.push(x);
      else all.push([x]);
      return all;
    }, []);
    expect(rows(done).map((row) => row.length)).toEqual([3, ROW_MAX]);
    expect(rows(planned).map((row) => row.length)).toEqual([ROW_MAX, 2]);
    for (const row of [...rows(done), ...rows(planned)]) row.slice(1).forEach((x, i) => expect(Math.abs(x - (row[i] ?? 0))).toBeGreaterThan(13));
  });

  it('only pushes the newest steps down when older ones come in', () => {
    const few = roadPlan({ done: 6, now: 1, planned: 4 });
    const all = roadPlan({ done: 15, now: 1, planned: 4 });
    expect(all.done.slice(-6).map(([x]) => x)).toEqual(few.done.map(([x]) => x));
    const moved = all.here[1] - few.here[1];
    expect(all.planned.map(([x, y]) => [x, Math.round((y - moved) * 10)])).toEqual(few.planned.map(([x, y]) => [x, Math.round(y * 10)]));
    expect(all.height - few.height).toBeCloseTo(moved);
  });

  it('runs without a break beside the list: through every mark to the seal and on to the end', () => {
    const plan = listPlan([[17, 40], [31, 110]], [24, 180], [[17, 260], [31, 330]], 400);
    expect(plan.walked).toMatch(/^M29 16C.* 17 40C.* 31 110C.* 24 180$/);
    expect(plan.ahead).toMatch(/^M24 180C.* 17 260C.* 31 330C.* 27 376$/);
    expect(listPlan([], [24, 50], [], 90).walked).toBe('M36 26C34 30 26 46 24 50');
  });

  it('lists the released steps by day', () => {
    const days = ROAD_DONE.map((step) => step.date);
    expect(days).toEqual([...days].sort());
  });

  it('cuts the same edge for the same sheet, never deeper than asked', () => {
    expect(deckle(3, 8, 5, 4)).toBe(deckle(3, 8, 5, 4));
    expect(deckle(3, 8, 5, 4)).not.toBe(deckle(4, 8, 5, 4));
    const cuts = [...deckle(3, 40, 30, 4).matchAll(/(\d+(?:\.\d+)?)px/g)].map((match) => Number(match[1]));
    expect(cuts).toHaveLength(140);
    expect(Math.max(...cuts)).toBeLessThanOrEqual(4);
  });
});
