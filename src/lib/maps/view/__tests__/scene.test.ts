/** What a player's browser puts together from the views of a map with fog */
import { describe, expect, it } from 'vitest';
import { coarsestTiles, neededTiles, piecesOf } from '../draw';
import { sceneOfViews, withRoom, type SeenView } from '../scene';
import { tileName } from '../../tiles';

const view = (id: string, left: number, top: number, columns: number, rows: number, files: SeenView['files'] = []): SeenView => ({ id, first: 0, keys: ['k'], look: 'clouds', files, mask: { left, top, columns, rows, open: new Uint8Array(columns * rows).fill(1) } });

describe('sceneOfViews', () => {
  it('lays the views of two groups where they belong', () => {
    const { size, start, parts, fog } = sceneOfViews('s', [view('a', 100, 70, 4, 2), view('b', 102, 71, 4, 3)]);
    expect([size, start]).toEqual([{ width: 48, height: 32 }, { x: 800, y: 560 }]);
    expect(parts.map(({ x, y }) => [x, y])).toEqual([[0, 0], [16, 8]]);
    expect([...(fog?.cells.open ?? [])]).toEqual([1, 1, 1, 1, 0, 0, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 1, 1, 0, 0, 1, 1, 1, 1]);
  });

  it('asks for the tiles of its box only, by the names they have in the files', () => {
    const files = [{ path: 'f', key: 0, tiles: [{ level: 0, x: 5, y: 3, length: 10 }, { level: 0, x: 6, y: 3, length: 20 }, { level: 1, x: 2, y: 1, length: 30 }, { level: 1, x: 3, y: 1, length: 30 }] }];
    // From the middle of tile 5/3 to the middle of 6/3
    const [part] = sceneOfViews('s', [view('a', 5 * 64 + 32, 3 * 64, 64, 64, files)]).parts;
    const screen = { x: 0, y: 0, scale: 1, width: 512, height: 512 };
    expect(coarsestTiles(part.sheet).map(tileName)).toEqual(['1/2/1', '1/3/1']);
    expect(neededTiles(part.sheet, screen, 1).map(tileName).slice(2).sort()).toEqual(['0/5/3', '0/6/3']);
    expect(part.source.place({ level: 0, x: 6, y: 3 })).toEqual({ path: 'f', key: 0, start: 10, end: 30 });
    expect(part.source.place({ level: 0, x: 7, y: 3 })).toBeNull();
    const [first] = piecesOf(part.sheet, screen, 1, tileName);
    expect(first).toEqual({ picture: '0/5/3', from: { x: 0, y: 0, width: 512, height: 512 }, to: { x: -256, y: 0, width: 512, height: 512 } });
  });

  it('takes finer tiles where a coarser one is missing, and nothing for what is covered', () => {
    const tiles = [{ level: 0, x: 4, y: 2, length: 10 }, { level: 0, x: 6, y: 2, length: 10 }, { level: 1, x: 3, y: 1, length: 10 }];
    const [part] = sceneOfViews('s', [{ ...view('a', 4 * 64, 2 * 64, 256, 128, [{ path: 'f', key: 7, tiles }]), first: 7 }]).parts;
    const screen = { x: 0, y: 0, scale: 0.25, width: 512, height: 256 };
    expect(coarsestTiles(part.sheet).map(tileName)).toEqual(['0/4/2', '0/5/2', '0/4/3', '0/5/3', '1/3/1']);
    const there = (tile: Parameters<typeof tileName>[0]) => (part.source.place(tile) ? tileName(tile) : null);
    expect(piecesOf(part.sheet, screen, 1, there).map(({ picture, to }) => [picture, to.x, to.width])).toEqual([['0/4/2', 0, 128], ['1/3/1', 256, 256]]);
    // Keys count from the first the head still has
    expect(part.source.place(tiles[0])?.key).toBe(0);
  });
});

describe('withRoom', () => {
  const scene = sceneOfViews('s', [view('a', 100, 70, 4, 2)]);

  it('adds fog where a point lies beside it, and leaves everything on its spot', () => {
    // 10 left of it with 6 around: two cells; 1 below it with 6: one cell
    const wide = withRoom(scene, [{ x: 790, y: 577 }, { x: 810, y: 565 }], 6);
    expect([wide.start, wide.size]).toEqual([{ x: 784, y: 560 }, { width: 48, height: 24 }]);
    expect(wide.parts.map(({ x, y }) => [x, y])).toEqual([[16, 0]]);
    expect([...(wide.fog?.cells.open ?? [])]).toEqual([0, 0, 1, 1, 1, 1, 0, 0, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0]);
  });

  it('stays the same with nobody beside it', () => {
    expect(withRoom(scene, [], 6)).toBe(scene);
    expect(withRoom(scene, [{ x: 801, y: 561 }], 6)).toBe(scene);
  });
});
