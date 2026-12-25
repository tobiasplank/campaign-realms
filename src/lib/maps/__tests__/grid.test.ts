import { describe, expect, it } from 'vitest';
import { cellAt, cellCenter, cellCorners, cellDistance, fitHexes, fitSquares, GRID_SHAPES, normalized, refined, type MapGrid } from '../grid';

const grids = GRID_SHAPES.flatMap((shape): MapGrid[] => [
  { shape, size: 70, originX: 12.5, originY: -33 },
  { shape, size: 9.25, originX: -100_000, originY: 80_000 },
]);

describe('map grid', () => {
  it.each(grids)('finds every cell again from its center and from points near its corners ($shape, $size)', (grid) => {
    for (let a = -6; a <= 6; a += 1) {
      for (let b = -6; b <= 6; b += 1) {
        const center = cellCenter(grid, { a, b });
        expect(cellAt(grid, center)).toEqual({ a, b });
        for (const corner of cellCorners(grid, { a, b })) {
          expect(cellAt(grid, { x: center.x + (corner.x - center.x) * 0.97, y: center.y + (corner.y - center.y) * 0.97 })).toEqual({ a, b });
        }
      }
    }
  });

  it.each(['hex_point', 'hex_flat'] as const)('gives a hexagon six neighbours at the same distance (%s)', (shape) => {
    const grid: MapGrid = { shape, size: 50, originX: 0, originY: 0 };
    for (const [a, b] of [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]]) {
      const center = cellCenter(grid, { a, b });
      expect(Math.hypot(center.x, center.y)).toBeCloseTo(50);
      expect(cellDistance(shape, { a: 0, b: 0 }, { a, b })).toBe(1);
    }
    expect(cellDistance(shape, { a: 0, b: 0 }, { a: 1, b: 1 })).toBe(2);
  });

  it('counts diagonals of squares as one cell', () => {
    expect(cellDistance('square', { a: 0, b: 0 }, { a: 3, b: -5 })).toBe(5);
  });

  it('fits squares to a printed grid with any number of cells', () => {
    const grid = fitSquares({ x: 103, y: 47, width: 350, height: 350 }, 5, 5);
    expect(grid).toEqual({ shape: 'square', size: 70, originX: 138, originY: 82 });
    expect(fitSquares({ x: 0, y: 0, width: 300, height: 200 }, 3, 2)?.size).toBe(100);
    expect(fitSquares({ x: 0, y: 0, width: 80, height: 80 }, 1, 1)?.size).toBe(80);
    expect(fitSquares({ x: 0, y: 0, width: 10, height: 10 }, 5, 5)).toBeNull();
    expect(fitSquares({ x: 0, y: 0, width: 100, height: 100 }, 0, 5)).toBeNull();
  });

  it.each(grids)('keeps the lines when the origin moves to the corner ($shape, $size)', (grid) => {
    const moved = normalized(grid);
    expect(Math.hypot(moved.originX, moved.originY)).toBeLessThanOrEqual(grid.size);
    const center = cellCenter(moved, cellAt(moved, { x: 500, y: 500 }));
    const before = cellCenter(grid, cellAt(grid, { x: 500, y: 500 }));
    expect(center.x).toBeCloseTo(before.x, 5);
    expect(center.y).toBeCloseTo(before.y, 5);
  });

  it('fits hexagons to a printed row or column', () => {
    expect(fitHexes('hex_point', { x: 100, y: 80 }, { x: 400, y: 86 }, 5)).toEqual({ shape: 'hex_point', size: 60, originX: 100, originY: 80 });
    expect(fitHexes('hex_flat', { x: 100, y: 380 }, { x: 95, y: 80 }, 6)?.size).toBe(50);
    expect(fitHexes('hex_point', { x: 100, y: 80 }, { x: 101, y: 400 }, 1)).toBeNull();
    expect(fitHexes('hex_flat', { x: 0, y: 0 }, { x: 0, y: 100 }, 0)).toBeNull();
  });

  it('takes away the error that grows towards the far end', () => {
    // Printed with 70, fitted by hand with 70.4: after 40 cells the line is 16 pixels off
    const grid: MapGrid = { shape: 'square', size: 70.4, originX: 35, originY: 35 };
    const better = refined(grid, { x: 35 + 40 * 70.4, y: 35 + 30 * 70.4 }, { x: 35 + 40 * 70, y: 35 + 30 * 70 });
    expect(better?.size).toBeCloseTo(70, 6);
    expect(better).toMatchObject({ originX: 35, originY: 35 });
    expect(refined(grid, { x: 35 + 40 * 70.4, y: 35 }, { x: 35 + 39 * 70.4, y: 35 })).toBeNull();
    expect(refined(grid, { x: 40, y: 40 }, { x: 41, y: 40 })).toBeNull();
  });
});
