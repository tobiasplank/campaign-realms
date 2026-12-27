import { describe, expect, it } from 'vitest';
import { cellCenter, type MapGrid } from '../grid';
import { formatLength } from '../drawing/measures';
import { cellsAlong, lengthFrom, scaleFrom, typedLength } from '../measure';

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

  it('knows exact diagonals and uneven cells', () => {
    const points = [{ x: 35, y: 35 }, { x: 245, y: 315 }];
    expect(cellsAlong(squares, points, 'grid')).toBe(4);
    expect(cellsAlong({ ...squares, exact: true }, points, 'grid')).toBe(5);
    expect(cellsAlong({ ...squares, stretch: 1.25 }, [{ x: 0, y: 0 }, { x: 210, y: 350 }], 'straight')).toBe(5);
  });

  it('stores a typed length so that it reads the same again', () => {
    for (const [lang, near, far] of [['de', '10 m', '1,5 km'], ['en', '10 ft.', '1.5 mi']] as const) {
      const [short, long] = [lengthFrom(10, false, lang), lengthFrom(1.5, true, lang)];
      expect([short?.unit, long?.unit]).toEqual(['ft', 'mi']);
      expect(short && formatLength(1, short, lang)).toBe(near);
      expect(long && formatLength(1, long, lang)).toContain(far.split(' ')[0]);
    }
    for (const typed of [0, -5, Number.NaN, 1e9]) expect(lengthFrom(typed, false, 'de')).toBeNull();
  });

  it('shows a stored length as it was typed', () => {
    for (const lang of ['de', 'en']) {
      for (const [typed, far] of [[1.5, false], [7.25, false], [0.8, true], [12, true]] as const) {
        const stored = lengthFrom(typed, far, lang);
        expect(stored && typedLength(stored, lang)).toEqual({ typed, far });
      }
    }
  });

  it('needs two points', () => {
    for (const way of ['grid', 'straight'] as const) {
      expect(cellsAlong(squares, [], way)).toBe(0);
      expect(cellsAlong(squares, [{ x: 5, y: 5 }], way)).toBe(0);
    }
  });

  it('finds the scale from a known distance', () => {
    expect(scaleFrom(squares, { x: 0, y: 0 }, { x: 281, y: 0 }, { value: 20, unit: 'ft' })).toEqual({ value: 4.98, unit: 'ft' });
    expect(scaleFrom(squares, { x: 0, y: 0 }, { x: 0, y: 0 }, { value: 20, unit: 'ft' })).toBeNull();
    expect(scaleFrom(squares, { x: 0, y: 0 }, { x: 7000, y: 0 }, { value: 0.1, unit: 'mi' })).toBeNull();
  });
});
