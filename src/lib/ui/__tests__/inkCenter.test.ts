import { describe, expect, it } from 'vitest';
import { inkShift } from '../inkCenter';

/** A figure in a font whose line reaches 80 above and 20 below the baseline */
const figure = (ascent: number, descent: number, left = 0, right = 40) => ({
  width: 40,
  actualBoundingBoxLeft: left,
  actualBoundingBoxRight: right,
  actualBoundingBoxAscent: ascent,
  actualBoundingBoxDescent: descent,
  fontBoundingBoxAscent: 80,
  fontBoundingBoxDescent: 20,
});

/** Middle of the drawn figure, measured from the middle of the line (positive: below) */
const middle = (metrics: ReturnType<typeof figure>) => (metrics.fontBoundingBoxAscent - metrics.fontBoundingBoxDescent) / 2 - (metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent) / 2;

describe('inkShift', () => {
  it('leaves a figure alone that already stands in the middle', () => {
    expect(inkShift(figure(60, 0))).toEqual({ x: 0, y: 0 });
  });

  it('lifts a hanging figure and lowers a tall one, so both end in the middle', () => {
    for (const metrics of [figure(45, 20), figure(70, 0), figure(45, 0)]) expect(middle(metrics) + inkShift(metrics).y).toBe(0);
    expect(inkShift(figure(45, 20)).y).toBeLessThan(0);
    expect(inkShift(figure(70, 0)).y).toBeGreaterThan(0);
  });

  it('evens out unequal room on the sides', () => {
    // Drawn from 4 to 30 of 40: the middle is 17 instead of 20
    expect(inkShift(figure(60, 0, -4, 30)).x).toBe(3);
  });
});
