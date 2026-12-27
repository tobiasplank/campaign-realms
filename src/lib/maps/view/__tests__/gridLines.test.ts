import { describe, expect, it } from 'vitest';
import { cellAt, type MapGrid } from '../../grid';
import { cellsIn, dashes, drawGrid, hexStrength, squareStep } from '../gridLines';

describe('lines of the grid', () => {
  it('shows every fifth or tenth line of squares when cells get small', () => {
    expect([1, 0.2, 0.1, 0.05, 0.02, 0.01].map((scale) => squareStep(70, scale))).toEqual([1, 1, 5, 5, 10, 0]);
  });

  it('fades hexagons instead, before so many are seen that drawing gets slow', () => {
    expect(hexStrength(70, 1)).toBe(1);
    expect(hexStrength(70, 0.3)).toBeCloseTo(0.5);
    expect(hexStrength(70, 0.2)).toBe(0);
  });

  it('draws many hexagons in several strokes and leaves none of them out', () => {
    const strokes: number[] = [];
    let cells = 0;
    const context = {
      save() {}, restore() {}, clip() {}, rect() {}, lineTo() {},
      beginPath: () => void (cells = 0),
      moveTo: () => void (cells += 1),
      stroke: () => void strokes.push(cells),
    } as unknown as CanvasRenderingContext2D;
    drawGrid(context, { shape: 'hex_point', size: 40, originX: 0, originY: 0, color: 'light', opacity: 40, shown: true }, { width: 2000, height: 1200 }, { x: 0, y: 0, scale: 1, width: 2000, height: 1200 }, 1);
    expect(Math.max(...strokes)).toBeLessThanOrEqual(200);
    // An area of 2000 to 1200 holds 1732 whole hexagons of this size
    expect(strokes.reduce((sum, count) => sum + count, 0)).toBeGreaterThan(1732);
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
