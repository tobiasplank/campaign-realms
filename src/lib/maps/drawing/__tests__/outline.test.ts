import { describe, expect, it } from 'vitest';
import { insideOf, outlinePoints, wallCount, wallSpot, type Outline } from '../outline';

const square: Outline = { shape: 'corners', corners: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }] };
/** The same room with a half round apse on its right side */
const apse: Outline = { shape: 'corners', corners: [{ x: 0, y: 0 }, { x: 4, y: 0, bend: 1 }, { x: 4, y: 4 }, { x: 0, y: 4 }] };
const circle: Outline = { shape: 'oval', x: 10, y: 10, width: 6, height: 6, turn: 0 };

const expectSpot = (spot: { x: number; y: number; turn: number }, x: number, y: number, turn: number) => {
  expect(spot.x).toBeCloseTo(x, 9);
  expect(spot.y).toBeCloseTo(y, 9);
  // 359.999... is the same direction as 0
  expect(Math.cos(((spot.turn - turn) * Math.PI) / 180)).toBeCloseTo(1, 9);
};

describe('outlines of a drawing', () => {
  it('counts the walls', () => {
    expect([wallCount(square), wallCount(circle)]).toEqual([4, 1]);
  });

  it('finds doors in straight walls', () => {
    expectSpot(wallSpot(square, 0, 0.25), 1, 0, 0);
    expectSpot(wallSpot(square, 3, 0.5), 0, 2, 270);
  });

  it('finds doors in bent walls, outwards and inwards', () => {
    expectSpot(wallSpot(apse, 1, 0), 4, 0, 0);
    expectSpot(wallSpot(apse, 1, 0.5), 6, 2, 90);
    expectSpot(wallSpot(apse, 1, 1), 4, 4, 180);
    const niche: Outline = { shape: 'corners', corners: [{ x: 0, y: 0, bend: -0.5 }, { x: 4, y: 0 }, { x: 4, y: 4 }] };
    expectSpot(wallSpot(niche, 0, 0.5), 2, 1, 0);
  });

  it('keeps a bent wall on one circle', () => {
    for (const bend of [0.1, 0.5, 1, -0.7]) {
      const outline: Outline = { shape: 'corners', corners: [{ x: 1, y: 2, bend }, { x: 5, y: 5 }, { x: 0, y: 9 }] };
      const half = 2.5;
      const radius = Math.abs((half * (1 + bend * bend)) / (2 * bend));
      const [a, b, c] = [0, 0.3, 0.8].map((at) => wallSpot(outline, 0, at));
      const [ab, bc, ca] = [Math.hypot(a.x - b.x, a.y - b.y), Math.hypot(b.x - c.x, b.y - c.y), Math.hypot(c.x - a.x, c.y - a.y)];
      const surface = Math.abs((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)) / 2;
      expect((ab * bc * ca) / (4 * surface)).toBeCloseTo(radius, 6);
    }
  });

  it('finds doors in circles and turned ovals, clockwise from the right', () => {
    expectSpot(wallSpot(circle, 0, 0), 13, 10, 90);
    expectSpot(wallSpot(circle, 0, 0.25), 10, 13, 180);
    expectSpot(wallSpot({ ...circle, width: 10, height: 2, turn: 90 }, 0, 0), 10, 15, 180);
  });

  it('survives two corners on one spot', () => {
    const flat: Outline = { shape: 'corners', corners: [{ x: 1, y: 1, bend: 1 }, { x: 1, y: 1 }, { x: 3, y: 1 }] };
    expect(outlinePoints(flat).every(({ x, y }) => Number.isFinite(x) && Number.isFinite(y))).toBe(true);
    expect(insideOf(flat)({ x: 9, y: 9 })).toBe(false);
  });

  it('knows what lies inside, the wall included', () => {
    const inSquare = insideOf(square);
    expect([inSquare({ x: 2, y: 2 }), inSquare({ x: 4, y: 1 }), inSquare({ x: 0, y: 0 }), inSquare({ x: 4.2, y: 1 })]).toEqual([true, true, true, false]);
    const inApse = insideOf(apse);
    expect([inApse({ x: 5.5, y: 2 }), inApse({ x: 5.9, y: 0.2 })]).toEqual([true, false]);
  });

  it('counts every spot of a round wall as inside', () => {
    for (const outline of [circle, apse, { ...circle, width: 40, height: 7, turn: 33 }] satisfies Outline[]) {
      const inside = insideOf(outline);
      for (let wall = 0; wall < wallCount(outline); wall += 1) for (let step = 0; step <= 500; step += 1) expect(inside(wallSpot(outline, wall, step / 500))).toBe(true);
    }
    expect(insideOf(circle)({ x: 13.1, y: 10 })).toBe(false);
  });
});
