import { describe, expect, it } from 'vitest';
import { deckle, HERE, listPlan, roadPlan, rowPoints, smoothPath } from '../road';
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
  });

  it('ends the walked part where we are and goes on from there, inside the parchment', () => {
    const plan = roadPlan(ROAD_DONE.length, ROAD_NOW.length, ROAD_PLANNED.length);
    expect(plan.walked.endsWith(`${HERE[0]} ${HERE[1]}`)).toBe(true);
    expect(plan.ahead.startsWith(`M${HERE[0]} ${HERE[1]}`)).toBe(true);
    for (const [x, y] of [...plan.donePoints, ...plan.nowPoints, ...plan.plannedPoints]) {
      expect(x).toBeGreaterThan(5);
      expect(x).toBeLessThan(95);
      expect(y).toBeGreaterThan(5);
      expect(y).toBeLessThan(95);
    }
  });

  it('leaves room between the texts of the done steps, however many there are', () => {
    for (const count of [1, 5, 9, 12]) {
      const { donePoints, doneWidth } = roadPlan(count, 1, 1);
      donePoints.slice(1).forEach(([x], i) => expect(x - (donePoints[i]?.[0] ?? 0)).toBeGreaterThan(doneWidth));
      expect(doneWidth).toBeLessThanOrEqual(9.75);
    }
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
