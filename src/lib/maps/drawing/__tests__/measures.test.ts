import { describe, expect, it } from 'vitest';
import { AREAS, formatLength, gridLines, SIDE, snappedTo } from '../measures';
import { cellCorners } from '../../grid';

const FEET = { value: 5, unit: 'ft' } as const;

describe('sizes of a drawn map', () => {
  it('are as large as their names say', () => {
    const wide = (lang: string) => Object.values(AREAS).map(({ width, cell }) => formatLength(width, cell, lang));
    expect(wide('de')).toEqual(['48 m', '300 m', '1,5 km', '80 km', '4.000 km']);
    expect(wide('en')).toEqual(['160 ft.', '1,000 ft.', '5,000 ft.', '50 mi.', '2,500 mi.']);
    expect(formatLength(2000, FEET, 'en')).toBe('1.9 mi.');
    for (const { width, height } of Object.values(AREAS)) expect(Math.max(width, height)).toBeLessThanOrEqual(SIDE.most);
  });

  it('snap to corners of squares, and to corners and middles of hexagons', () => {
    expect(snappedTo('square', { x: 3.4, y: -0.2 })).toEqual({ x: 3, y: 0 });
    for (const shape of ['hex_point', 'hex_flat'] as const) {
      const grid = gridLines(shape);
      const corners = cellCorners(grid, { a: 0, b: 0 });
      // The first cell touches both edges of the map
      expect(Math.min(...corners.map(({ x }) => x))).toBeCloseTo(0);
      expect(Math.min(...corners.map(({ y }) => y))).toBeCloseTo(0);
      expect(snappedTo(shape, { x: grid.originX + 0.1, y: grid.originY })).toEqual({ x: grid.originX, y: grid.originY });
      const { x, y } = corners[2];
      const near = snappedTo(shape, { x: x + 0.03, y: y - 0.03 });
      expect(near.x).toBeCloseTo(x);
      expect(near.y).toBeCloseTo(y);
    }
  });
});
