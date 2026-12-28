import { describe, expect, it } from 'vitest';
import type { MapGrid } from '../../grid';
import { figureWidth, landing, spotsAround } from '../spots';

const squares: MapGrid = { shape: 'square', size: 70, originX: 35, originY: 35 };
const map = { width: 1400, height: 1400 };

describe('spots of figures', () => {
  it('is as wide as the SRD says', () => {
    expect((['tiny', 'small', 'medium', 'large', 'huge', 'gargantuan'] as const).map((size) => figureWidth(squares, 99, size))).toEqual([35, 70, 70, 140, 210, 280]);
    expect(figureWidth(null, 50, 'large')).toBe(100);
    // Never wider than the cells of an uneven scan
    expect(figureWidth({ ...squares, stretch: 0.9 }, 99, 'medium')).toBeCloseTo(63);
  });

  it('lands in the middle of a cell, large ones on a corner, tiny ones in a quarter', () => {
    expect(landing(squares, 'medium', { x: 80, y: 130 })).toEqual({ x: 105, y: 105 });
    expect(landing(squares, 'large', { x: 80, y: 130 })).toEqual({ x: 70, y: 140 });
    expect(landing(squares, 'huge', { x: 80, y: 130 })).toEqual({ x: 105, y: 105 });
    expect(landing(squares, 'tiny', { x: 80, y: 130 })).toEqual({ x: 87.5, y: 122.5 });
    expect(landing(null, 'large', { x: 81.5, y: 130 })).toEqual({ x: 81.5, y: 130 });
  });

  it.each(['hex_point', 'hex_flat'] as const)('stands in the middle of hexagons at every size (%s)', (shape) => {
    const grid: MapGrid = { shape, size: 60, originX: 10, originY: 20 };
    for (const size of ['tiny', 'medium', 'large', 'gargantuan'] as const) expect(landing(grid, size, { x: 14, y: 26 })).toEqual({ x: 10, y: 20 });
  });

  it('landing twice changes nothing', () => {
    for (const grid of [squares, { ...squares, stretch: 1.1 }, { ...squares, shape: 'hex_flat' as const }]) {
      for (const size of ['tiny', 'medium', 'large'] as const) {
        const once = landing(grid, size, { x: 333, y: 512 });
        const twice = landing(grid, size, once);
        expect([twice.x, twice.y]).toEqual([expect.closeTo(once.x), expect.closeTo(once.y)]);
      }
    }
  });

  it.each([squares, { ...squares, shape: 'hex_point' as const }, null])('places a group side by side, on nobody and on the map', (grid) => {
    const taken = [{ x: 105, y: 105, size: 'medium' as const }];
    const sizes = ['medium', 'medium', 'large', 'small', 'huge'] as const;
    const spots = spotsAround(grid, 70, map, { x: 100, y: 100 }, sizes, taken);
    const all = [...taken, ...spots.map((spot, index) => ({ ...spot, size: sizes[index] }))];
    all.forEach((one, index) => {
      expect(one.x >= 0 && one.y >= 0 && one.x <= map.width && one.y <= map.height).toBe(true);
      for (const other of all.slice(index + 1)) expect(Math.hypot(one.x - other.x, one.y - other.y)).toBeGreaterThan(0.9 * (figureWidth(grid, 70, one.size) + figureWidth(grid, 70, other.size)) / 2);
    });
  });

  it('still says a spot where all is full', () => {
    expect(spotsAround(squares, 70, { width: 70, height: 70 }, { x: 30, y: 30 }, ['medium', 'medium'])).toEqual([{ x: 35, y: 35 }, { x: 35, y: 35 }]);
  });
});
