import { describe, expect, it } from 'vitest';
import { levelCount, levelFor, packPlan, storedSize, tileArea, tileGrid, tileName, visibleTiles, type MapView } from '../tiles';

const big = { width: 8192, height: 8192 };
const wide = { width: 1300, height: 600 };

describe('map tiles', () => {
  it('scales only pictures that are too large', () => {
    expect(storedSize({ width: 16384, height: 4096 })).toEqual({ width: 8192, height: 2048 });
    expect(storedSize(wide)).toEqual(wide);
    expect(storedSize({ width: 100_000, height: 2 })).toEqual({ width: 8192, height: 1 });
  });

  it('halves until the map fits into one tile', () => {
    expect(levelCount(big)).toBe(5);
    expect(levelCount({ width: 512, height: 300 })).toBe(1);
    expect(levelCount({ width: 513, height: 300 })).toBe(2);
    expect(tileGrid(big, 4)).toEqual({ columns: 1, rows: 1 });
  });

  it('packs every tile exactly once, at most 16 to a file', () => {
    const packs = packPlan(big);
    expect(packs).toHaveLength(23);
    expect(packs.every((pack) => pack.length > 0 && pack.length <= 16)).toBe(true);
    const names = packs.flat().map(tileName);
    expect(names).toHaveLength(341);
    expect(new Set(names).size).toBe(341);
    expect(packPlan(wide).flat()).toHaveLength(3 * 2 + 2 + 1);
  });

  it('cuts the tiles at the rim', () => {
    expect(tileArea(wide, { level: 0, x: 2, y: 1 })).toEqual({ x: 1024, y: 512, width: 276, height: 88 });
  });

  it('finds the tiles a view touches and nothing outside the map', () => {
    const view: MapView = { x: 500, y: -100, scale: 1, width: 600, height: 400 };
    expect(visibleTiles(big, view, 0).map(tileName)).toEqual(['0/0/0', '0/1/0', '0/2/0']);
    expect(visibleTiles(big, { ...view, x: 0, y: 0, width: 512, height: 512 }, 0)).toHaveLength(1);
    expect(visibleTiles(big, { ...view, x: 9000 }, 0)).toEqual([]);
    expect(visibleTiles(big, { x: 0, y: 0, scale: 0.05, width: 1000, height: 1000 }, 4)).toHaveLength(1);
  });

  it('picks a level that is sharp enough', () => {
    expect(levelFor(big, 1, 1)).toBe(0);
    expect(levelFor(big, 0.25, 1)).toBe(2);
    expect(levelFor(big, 0.25, 2)).toBe(1);
    expect(levelFor(big, 0.001, 1)).toBe(4);
    expect(levelFor(big, 8, 2)).toBe(0);
  });
});
