import { describe, expect, it } from 'vitest';
import { cellCenter, type MapGrid } from '../grid';
import { cellsAlong, lengthOf, scaleFrom } from '../measure';

const squares: MapGrid = { shape: 'square', size: 70, originX: 35, originY: 35 };
const hexes: MapGrid = { shape: 'hex_point', size: 50, originX: 10, originY: 20 };

describe('distances on a map', () => {
  it('counts cells along the grid, a diagonal of squares as one', () => {
    expect(cellsAlong(squares, [{ x: 40, y: 30 }, { x: 250, y: 235 }], 'grid')).toBe(3);
    expect(cellsAlong(hexes, [cellCenter(hexes, { a: 0, b: 0 }), cellCenter(hexes, { a: 1, b: 1 }), cellCenter(hexes, { a: 4, b: 1 })], 'grid')).toBe(5);
  });

  it('measures straight lines from point to point', () => {
    expect(cellsAlong(squares, [{ x: 0, y: 0 }, { x: 210, y: 280 }], 'straight')).toBe(5);
    expect(cellsAlong(squares, [{ x: 0, y: 0 }, { x: 70, y: 0 }, { x: 70, y: 70 }], 'straight')).toBe(2);
  });

  it('needs two points', () => {
    for (const way of ['grid', 'straight'] as const) {
      expect(cellsAlong(squares, [], way)).toBe(0);
      expect(cellsAlong(squares, [{ x: 5, y: 5 }], way)).toBe(0);
    }
  });

  it('tells feet and miles, and very short miles in feet', () => {
    expect(lengthOf(6, { value: 5, unit: 'ft' })).toEqual({ value: 30, unit: 'foot' });
    expect(lengthOf(3, { value: 6, unit: 'mi' })).toEqual({ value: 18, unit: 'mile' });
    expect(lengthOf(1, { value: 0.05, unit: 'mi' })).toEqual({ value: 264, unit: 'foot' });
    expect(lengthOf(0, { value: 6, unit: 'mi' })).toEqual({ value: 0, unit: 'mile' });
  });

  it('finds the scale from a known distance', () => {
    expect(scaleFrom(squares, { x: 0, y: 0 }, { x: 281, y: 0 }, { value: 20, unit: 'ft' })).toEqual({ value: 4.98, unit: 'ft' });
    expect(scaleFrom(squares, { x: 0, y: 0 }, { x: 0, y: 0 }, { value: 20, unit: 'ft' })).toBeNull();
    expect(scaleFrom(squares, { x: 0, y: 0 }, { x: 7000, y: 0 }, { value: 0.1, unit: 'mi' })).toBeNull();
  });
});
