/** Tiles of a view and what stands in for missing ones (plan 09) */
import { describe, expect, it } from 'vitest';
import { levelCount, tileName, type TileAt } from '../../tiles';
import { fitView, zoomAt } from '../camera';
import { neededTiles, piecesOf } from '../draw';
import { haveRoom, underPanel } from '../names';

const size = { width: 4000, height: 2000 };
const screen = { width: 1000, height: 800 };
const whole = fitView(size, screen);
const near = zoomAt(size, whole, { x: 500, y: 400 }, 4);
const top = levelCount(size) - 1;
const all = (tile: TileAt) => tileName(tile);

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

describe('haveRoom', () => {
  it('lets the earlier name stay where two would lie on each other', () => {
    const box = (x: number, y: number) => ({ x, y, width: 100, height: 20 });
    expect(haveRoom([box(0, 0), box(60, 10), box(100, 10), box(60, 20)])).toEqual([true, false, true, false]);
  });
});

describe('underPanel', () => {
  const bar = { left: 16, top: 16, right: 300, bottom: 60 };
  it('hides a name that lies partly under a bar, not one beside it', () => {
    expect(underPanel({ x: 320, y: 40, width: 80, height: 30 }, [bar])).toBe(true);
    expect(underPanel({ x: 200, y: 59, width: 80, height: 30 }, [bar])).toBe(true);
    expect(underPanel({ x: 200, y: 60, width: 80, height: 30 }, [bar])).toBe(false);
    expect(underPanel({ x: 341, y: 40, width: 80, height: 30 }, [bar])).toBe(false);
  });
});
