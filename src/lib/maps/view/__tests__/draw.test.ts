/** Tiles of a view and what stands in for missing ones (plan 09) */
import { describe, expect, it } from 'vitest';
import { levelCount, tileName, type TileAt } from '../../tiles';
import { fitView, zoomAt } from '../camera';
import { edgeParts, filledBy, neededTiles, piecesOf, sidesInSight } from '../draw';

const size = { width: 4000, height: 2000 };
const screen = { width: 1000, height: 800 };
const whole = fitView(size, screen);
const near = zoomAt(size, whole, { x: 500, y: 400 }, 4);
const top = levelCount(size) - 1;
const all = (tile: TileAt) => tileName(tile);

describe('filledBy', () => {
  it('shows the middle of a map without an empty rim', () => {
    expect(filledBy({ width: 2000, height: 1000 }, { width: 100, height: 100 })).toEqual({ x: 500, y: 0, width: 1000, height: 1000, scale: 0.1 });
    expect(filledBy({ width: 1000, height: 1000 }, { width: 200, height: 100 })).toEqual({ x: 0, y: 250, width: 1000, height: 500, scale: 0.2 });
    // A small map grows
    expect(filledBy({ width: 50, height: 50 }, { width: 100, height: 100 }).scale).toBe(2);
  });
});

describe('neededTiles', () => {
  it('asks for the coarsest tile first and then from the middle outwards', () => {
    const names = neededTiles(size, near, 1);
    expect(names[0]).toEqual({ level: top, x: 0, y: 0 });
    expect(new Set(names.map(tileName)).size).toBe(names.length);
    expect(names.slice(1).every(({ level }) => level === 0)).toBe(true);
  });

  it('asks for a small map only once', () => {
    const small = { width: 300, height: 200 };
    expect(neededTiles(small, fitView(small, screen), 1)).toEqual([{ level: 0, x: 0, y: 0 }]);
  });
});

describe('piecesOf', () => {
  it('covers the screen without gaps or overlaps', () => {
    const pieces = piecesOf(size, { ...near, x: near.x + 0.37 }, 1.5, all);
    const rows = new Map<number, typeof pieces>();
    for (const piece of pieces) rows.set(piece.to.y, [...(rows.get(piece.to.y) ?? []), piece]);
    for (const row of rows.values()) {
      row.sort((a, b) => a.to.x - b.to.x);
      for (const [index, piece] of row.entries()) if (index > 0) expect(piece.to.x).toBe(row[index - 1].to.x + row[index - 1].to.width);
      expect(row[0].to.x).toBeLessThanOrEqual(0);
    }
  });

  it('takes the matching part of a coarser tile while a sharp one is missing', () => {
    const [piece] = piecesOf(size, near, 1, (tile) => (tile.level === top ? tileName(tile) : null));
    expect(piece.picture).toBe(`${top}/0/0`);
    expect(piece.from.width).toBeCloseTo(512 / 2 ** top);
    expect(piecesOf(size, near, 1, () => null)).toEqual([]);
  });
});

describe('the sheet around a map', () => {
  it('finds the sides the canvas shows, clockwise and cut to it', () => {
    expect(sidesInSight({ left: 50, top: 40, right: 950, bottom: 760 }, 1000, 800, 10)).toEqual([
      { x: 50, y: 40, quarter: 0, length: 900, from: 0, to: 900 },
      { x: 950, y: 40, quarter: 1, length: 720, from: 0, to: 720 },
      { x: 950, y: 760, quarter: 2, length: 900, from: 0, to: 900 },
      { x: 50, y: 760, quarter: 3, length: 720, from: 0, to: 720 },
    ]);
    // Only its upper left corner
    expect(sidesInSight({ left: 100, top: 200, right: 9000, bottom: 9000 }, 1000, 800, 10)).toEqual([
      { x: 100, y: 200, quarter: 0, length: 8900, from: 0, to: 910 },
      { x: 100, y: 9000, quarter: 3, length: 8800, from: 8190, to: 8800 },
    ]);
    expect(sidesInSight({ left: -5000, top: -5000, right: 5000, bottom: 5000 }, 1000, 800, 10)).toEqual([]);
  });

  it('covers a side with the strip without gaps', () => {
    const parts = edgeParts({ from: 30, to: 4000 }, 0.5, 410);
    expect(parts[0]).toEqual({ from: 470, length: 1834, at: 30 });
    let end = 30;
    for (const { at, length } of parts) {
      expect(at).toBeCloseTo(end);
      end = at + length * 0.5;
    }
    expect(end).toBeCloseTo(4000);
  });
});
