import { describe, expect, it } from 'vitest';
import { cellAt, cellCenter, cellCorners, cellDistance, farCorner, fitHexes, fitSquares, GRID_SHAPES, laidLike, normalized, refined, straightCells, type MapGrid } from '../grid';

const grids = GRID_SHAPES.flatMap((shape): MapGrid[] => [
  { shape, size: 70, originX: 12.5, originY: -33 },
  { shape, size: 9.25, originX: -100_000, originY: 80_000 },
  { shape, size: 70, originX: 12.5, originY: -33, stretch: 1.2 },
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

  it('counts them as long as they are when asked to, and hexagons as always', () => {
    expect(cellDistance('square', { a: 0, b: 0 }, { a: 3, b: -4 }, true)).toBe(5);
    expect(cellDistance('hex_flat', { a: 0, b: 0 }, { a: 1, b: 1 }, true)).toBe(2);
  });

  it('fits cells that are higher than wide', () => {
    const frame = { x: 100, y: 50, width: 350, height: 364 };
    const grid = fitSquares(frame, 5, 5, true);
    expect(grid).toMatchObject({ size: 70, originX: 135, originY: 86.4 });
    expect(grid?.stretch).toBeCloseTo(1.04);
    // Ten cells down are as far as ten to the side
    expect(straightCells(grid as MapGrid, { x: 0, y: 0 }, { x: 0, y: 728 })).toBeCloseTo(10);
    expect(fitSquares({ ...frame, height: 350 }, 5, 5, true)).not.toHaveProperty('stretch');
    expect(fitSquares({ ...frame, height: 460 }, 5, 5, true)).toBeNull();
    expect(fitSquares({ ...frame, height: 460 }, 5, 0, true)).toBeNull();
  });

  it('forgets the stretch when the next fit is even', () => {
    const look = { shape: 'square', size: 70, originX: 0, originY: 0, stretch: 1.1, opacity: 40 } as const;
    expect(laidLike(look, { shape: 'square', size: 60, originX: 1, originY: 2 })).toEqual({ shape: 'square', size: 60, originX: 1, originY: 2, opacity: 40 });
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
    expect(Math.hypot(moved.originX, moved.originY)).toBeLessThanOrEqual(grid.size * (grid.stretch ?? 1));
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

  it.each(GRID_SHAPES)('finds a spot far from the frame, on the map and on the grid (%s)', (shape) => {
    for (const [originX, originY] of [[100, 90], [1900, 90], [1900, 950], [100, 950]]) {
      const grid: MapGrid = { shape, size: 70, originX, originY };
      const spot = farCorner(grid, { width: 2000, height: 1000 });
      expect(Math.abs(spot.x - originX)).toBeGreaterThan(1500);
      expect(Math.abs(spot.y - originY)).toBeGreaterThan(600);
      expect(spot.x > 0 && spot.x < 2000 && spot.y > 0 && spot.y < 1000).toBe(true);
      const cell = cellAt(grid, { x: spot.x + 1, y: spot.y + 1 });
      expect([cellCenter(grid, cell), ...cellCorners(grid, cell)].some(({ x, y }) => Math.hypot(x - spot.x, y - spot.y) < 1e-6)).toBe(true);
      // Left where it is, nothing changes
      expect(refined(grid, spot, spot)?.size).toBeCloseTo(70, 9);
    }
  });

  it('corrects width and height each for itself', () => {
    const grid: MapGrid = { shape: 'hex_point', size: 70.4, originX: 35, originY: 35 };
    const from = { x: 35 + 40 * 70.4, y: 35 + 30 * 70.4 };
    const better = refined(grid, from, { x: 35 + 40 * 70, y: 35 + 30 * 71.4 }, true);
    expect(better?.size).toBeCloseTo(70, 6);
    expect(better?.stretch).toBeCloseTo(71.4 / 70, 6);
    // Once more, now from uneven cells back to even ones
    const again = refined({ ...grid, size: 70, stretch: 1.02 }, { x: 35 + 700, y: 35 + 714 }, { x: 35 + 700, y: 35 + 700 }, true);
    expect(again).toEqual({ shape: 'hex_point', size: 70, originX: 35, originY: 35 });
    // A point straight beside the first cell says nothing about the height
    expect(refined(grid, { x: from.x, y: 35 }, { x: from.x - 5, y: 36 }, true)).toBeNull();
  });
});
