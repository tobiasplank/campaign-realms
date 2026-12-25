import { describe, expect, it } from 'vitest';
import { cellAt, type MapGrid } from '../../grid';
import { cellsIn, dashes, hexStrength, squareStep } from '../gridLines';

describe('lines of the grid', () => {
  it('shows every fifth or tenth line of squares when cells get small', () => {
    expect([1, 0.2, 0.1, 0.05, 0.02, 0.01].map((scale) => squareStep(70, scale))).toEqual([1, 1, 5, 5, 10, 0]);
  });

  it('fades hexagons instead', () => {
    expect(hexStrength(70, 1)).toBe(1);
    expect(hexStrength(90, 0.1)).toBeCloseTo(0.5);
    expect(hexStrength(70, 0.05)).toBe(0);
  });

  it('fills a side evenly with dashes', () => {
    for (const side of [3, 12, 70, 333.3]) {
      const { pattern, offset } = dashes(side, 8);
      const count = side / (pattern[0] + pattern[1]);
      expect(count).toBeCloseTo(Math.max(1, Math.round(side / 8)));
      // Half a dash before the corner, half behind it
      expect(offset).toBeCloseTo(pattern[0] / 2);
    }
  });

  it.each(['hex_point', 'hex_flat'] as const)('leaves out no hexagon that is seen (%s)', (shape) => {
    const grid: MapGrid = { shape, size: 40, originX: 13, originY: 7 };
    const { a, b } = cellsIn(grid, 100, 50, 900, 640);
    for (let x = 100; x <= 900; x += 20) {
      for (let y = 50; y <= 640; y += 10) {
        const cell = cellAt(grid, { x, y });
        expect(cell.a >= a[0] && cell.a <= a[1] && cell.b >= b[0] && cell.b <= b[1]).toBe(true);
      }
    }
  });
});
