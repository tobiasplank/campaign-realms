import { describe, expect, it } from 'vitest';
import { tileName } from '../../tiles';
import { coveredMask, shownCells, withShape, type FogMask } from '../mask';
import { coveredTight } from '../tight';
import type { ViewFile } from '../view';
import { fogWork, tilesAbove } from '../viewTiles';

const shift = { x: 5, y: 9 };
const box = (x: number, y: number, right: number, bottom: number) => ({ kind: 'box', from: { x, y }, to: { x: right, y: bottom } }) as const;
/** Files of `each` tiles that show the mask */
function filesOf(mask: FogMask, each: number): ViewFile[] {
  const tiles = fogWork(null, mask, shift).make.map(({ tile }) => ({ ...tile, length: 100 }));
  return Array.from({ length: Math.ceil(tiles.length / each) }, (_, index) => ({ path: `f${index}`, key: 0, tiles: tiles.slice(index * each, (index + 1) * each) }));
}
const count = (cells: Uint8Array) => cells.reduce((sum, cell) => sum + cell, 0);

describe('covering without room for new pictures', () => {
  it.each([
    ['a large map', { width: 4096, height: 3072 }, box(600, 600, 700, 700)],
    ['at the edge of two tiles', { width: 4096, height: 3072 }, box(1000, 600, 1050, 700)],
    ['a last tile of one cell', { width: 1032, height: 1032 }, box(1024, 0, 1032, 1032)],
    ['beside a last tile of two cells', { width: 1040, height: 1040 }, box(900, 900, 1040, 1040)],
  ])('keeps no picture of what is covered: %s', (_, size, spot) => {
    const have = withShape(coveredMask(size), { kind: 'all' }, true);
    const after = withShape(have, spot, false);
    for (const each of [1, 3, 8]) {
      const { stored, files } = coveredTight(have, filesOf(have, each), after, shift);
      // Never more than was asked to stay
      expect(stored.open.every((cell, index) => cell <= after.open[index])).toBe(true);
      const { make, drop } = fogWork(have, stored, shift);
      const changed = new Set([...make.map(({ tile }) => tile), ...drop].map(tileName));
      const there = files.flatMap(({ tiles }) => tiles.map(tileName));
      expect(there.filter((name) => changed.has(name))).toEqual([]);
      // Whatever is seen has its sharp picture
      const seen = fogWork(null, stored, shift).make.map(({ tile }) => tile).filter(({ level }) => level === 0);
      expect(seen.map(tileName).filter((name) => !there.includes(name))).toEqual([]);
    }
  });

  it('covers one whole tile and no cell beside it when its file holds nothing else', () => {
    const have = withShape(coveredMask({ width: 4096, height: 3072 }), { kind: 'all' }, true);
    const { stored } = coveredTight(have, filesOf(have, 1), withShape(have, box(700, 700, 800, 800), false), shift);
    expect(count(shownCells(have)) - count(shownCells(stored))).toBe(64 * 64);
  });

  it('leaves gaps in the coarser levels, which the next change fills', () => {
    const have = withShape(coveredMask({ width: 4096, height: 3072 }), { kind: 'all' }, true);
    const { stored, files } = coveredTight(have, filesOf(have, 1), withShape(have, box(700, 700, 800, 800), false), shift);
    const there = new Set(files.flatMap(({ tiles }) => tiles.map(tileName)));
    const next = withShape(stored, box(3000, 2000, 3100, 2100), false);
    const [made, all] = [fogWork(stored, next, shift, there).make.map(({ tile }) => tileName(tile)), tilesAbove(fogWork(null, next, shift).make.map(({ tile }) => tile).filter(({ level }) => level === 0)).flat().map(tileName)];
    expect(all.filter((name) => !there.has(name) && !made.includes(name))).toEqual([]);
  });
});
