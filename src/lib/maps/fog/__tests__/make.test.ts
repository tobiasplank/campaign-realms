import { describe, expect, it } from 'vitest';
import { lockTile, openTile, tileKey } from '../../tileKeys';
import { tileName, type TileAt } from '../../tiles';
import { makeFiles, packFiles, tilesNeeded, type LockedTile, type MadeFile, type MakeInput } from '../make';
import { coveredMask, shownCells, withShape, type FogMask } from '../mask';
import { fogWork, viewTile } from '../viewTiles';
import { codec, pixelAt, pixelsOf, plain, tileOf } from './pixels';

const [mapKey, viewKey] = [new Uint8Array(32).fill(1), new Uint8Array(32).fill(2)];
const shift = { x: 5, y: 9 };
const map = coveredMask({ width: 1536, height: 1024 });
const box = (x: number, y: number, right: number, bottom: number) => ({ kind: 'box', from: { x, y }, to: { x: right, y: bottom } }) as const;

const lock = async (key: Uint8Array, tile: TileAt, picture: Uint8Array): Promise<LockedTile> => ({ tile, bytes: await lockTile(await tileKey(key, tile), tile, picture) });
/** The six tiles of the map, each in a red of its own */
const ofMap = () => Promise.all([0, 1, 2, 3, 4, 5].map((index) => lock(mapKey, { level: 0, x: index % 3, y: Math.floor(index / 3) }, plain(tileOf(10 * (index + 1))))));

/** All tiles in the files, still locked */
function tilesIn(files: readonly MadeFile[]): Map<string, LockedTile> {
  const found = new Map<string, LockedTile>();
  for (const { tiles, bytes } of files) {
    let at = 0;
    for (const { length, ...tile } of tiles) {
      found.set(tileName(tile), { tile, bytes: bytes.slice(at, at + length) });
      at += length;
    }
  }
  return found;
}
const read = async (locked: LockedTile | undefined, key = viewKey) => {
  const picture = locked && (await openTile(await tileKey(key, locked.tile), locked.tile, locked.bytes));
  if (!picture) throw new Error('not to be opened');
  return pixelsOf(picture);
};

const input = async (before: FogMask | null, after: FogMask, more: Partial<MakeInput> = {}): Promise<MakeInput> => ({
  mask: { size: after.size, columns: after.columns },
  shown: shownCells(after),
  shift,
  mapKey,
  viewKey,
  make: fogWork(before, after, shift).make,
  keep: [],
  ofMap: await ofMap(),
  ofView: [],
  ...more,
});

describe('pictures of a view', () => {
  it('hold what is uncovered and nothing else', async () => {
    const mask = withShape(map, box(0, 0, 700, 400), true);
    const tiles = tilesIn(await makeFiles(await input(null, mask), codec));
    expect([...tiles.keys()].sort()).toEqual([{ x: 0, y: 0 }, { x: 1, y: 0 }].map((tile) => tileName(viewTile(tile, shift))).sort());
    const [left, right] = [await read(tiles.get(tileName(viewTile({ x: 0, y: 0 }, shift)))), await read(tiles.get(tileName(viewTile({ x: 1, y: 0 }, shift))))];
    expect(pixelAt(left, 100, 100)).toEqual([10, 100, 200, 255]);
    // Also the color of hidden pixels is gone, not only their opacity
    expect(pixelAt(left, 100, 450)).toEqual([0, 0, 0, 0]);
    expect(pixelAt(right, 100, 100)).toEqual([20, 100, 200, 255]);
    expect(pixelAt(right, 300, 100)).toEqual([0, 0, 0, 0]);
  });

  it('make a coarser tile only from the finished ones below it', async () => {
    const mask = withShape(map, box(0, 0, 1536, 400), true);
    const made = await input(null, mask);
    const tiles = tilesIn(await makeFiles(made, codec));
    expect(made.make.some(({ tile }) => tile.level === 1)).toBe(true);
    for (const { tile } of made.make.filter(({ tile: { level } }) => level === 1)) {
      const { width, height, data } = await read(tiles.get(tileName(tile)));
      expect([width, height]).toEqual([512, 512]);
      // The lower tiles of the map (reds from 40 on) are hidden
      for (let at = 0; at < data.length; at += 4) if (data[at] >= 40) throw new Error(`hidden color at ${at}`);
    }
  });

  it('take a tile that is quite open as it is', async () => {
    let encoded = 0;
    const counting = { ...codec, encode: (pixels: Parameters<typeof codec.encode>[0]) => ((encoded += 1), codec.encode(pixels)) };
    const mask = withShape(map, box(0, 0, 540, 540), true);
    const made = await input(null, mask);
    const tiles = tilesIn(await makeFiles(made, counting));
    expect(pixelAt(await read(tiles.get(tileName(viewTile({ x: 0, y: 0 }, shift)))), 511, 511)).toEqual([10, 100, 200, 255]);
    expect(encoded).toBe(made.make.filter(({ state }) => state === 'partly').length);
    expect(encoded).toBeLessThan(made.make.length);
  });

  it('move kept tiles and read old ones with the key they had', async () => {
    const [before, old] = [withShape(map, box(0, 0, 1536, 512), true), new Uint8Array(32).fill(3)];
    const first = tilesIn(await makeFiles(await input(null, before, { viewKey: old }), codec));
    const after = withShape(before, box(1100, 0, 1536, 512), false);
    const { make } = fogWork(before, after, shift);
    const keep = [viewTile({ x: 0, y: 0 }, shift)];
    const needed = tilesNeeded(make, keep);
    expect(needed.has(tileName(keep[0]))).toBe(true);
    // Children nobody sees are asked for too; the view doesn't have them
    const ofView = [...needed].flatMap((name) => first.get(name) ?? []).map((locked) => ({ ...locked, key: old }));
    const tiles = tilesIn(await makeFiles(await input(before, after, { keep, ofView }), codec));
    expect(pixelAt(await read(tiles.get(tileName(keep[0]))), 5, 5)).toEqual([10, 100, 200, 255]);
    await expect(read(tiles.get(tileName(keep[0])), old)).rejects.toThrow();
    const right = await read(tiles.get(tileName(viewTile({ x: 2, y: 0 }, shift))));
    expect(pixelAt(right, 300, 100)).toEqual([0, 0, 0, 0]);
  });

  it('stop when a tile is missing or belongs to another map', async () => {
    const mask = withShape(map, box(0, 0, 400, 400), true);
    await expect(makeFiles(await input(null, mask, { ofMap: [] }), codec)).rejects.toThrow('tile of the map missing');
    await expect(makeFiles(await input(null, mask, { mapKey: viewKey }), codec)).rejects.toThrow('tile of another map');
    await expect(makeFiles(await input(null, mask, { keep: [{ level: 0, x: 1, y: 1 }] }), codec)).rejects.toThrow('tile of the view missing');
  });

  it('stand eight in a file, filled up to an even size', () => {
    const tiles = Array.from({ length: 9 }, (_, x) => ({ tile: { level: 0, x, y: 0 }, bytes: new Uint8Array(10_000).fill(x) }));
    const files = packFiles(tiles, codec.random);
    expect(files.map(({ tiles: some, bytes }) => [some.length, bytes.length])).toEqual([[8, 131_072], [1, 65_536]]);
    expect([files[0].bytes[79_999], files[0].bytes[80_000], files[0].bytes[131_071]]).toEqual([7, 7, 7]);
    expect([files[1].bytes[9_999], files[1].bytes[10_000]]).toEqual([8, 7]);
  });
});
