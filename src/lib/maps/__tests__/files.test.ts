/** Tiles in their files, room and left over files (plan 09, phase 2) */
import { describe, expect, it } from 'vitest';
import { estimatedBytes, leftoverFiles, placeOfTile, tileFrom } from '../files';
import type { MapPayload, MapPicture } from '../map';
import { lockTile, tileKey } from '../tileKeys';
import { packPlan } from '../tiles';

const size = { width: 5000, height: 1300 };
const plan = packPlan(size);
const picture: MapPicture = { ...size, key: '', files: plan.map((tiles, index) => ({ path: `file-${index}`, lengths: tiles.map((_, at) => 100 + index * 10 + at) })) };

describe('placeOfTile', () => {
  it('finds every tile where the plan put it', () => {
    plan.forEach((tiles, index) => {
      let start = 0;
      tiles.forEach((tile, at) => {
        const end = start + picture.files[index].lengths[at];
        expect(placeOfTile(picture, tile)).toEqual({ path: `file-${index}`, start, end });
        start = end;
      });
    });
  });

  it('knows no tile beside the map', () => {
    for (const tile of [{ level: 0, x: 10, y: 0 }, { level: 0, x: 0, y: 3 }, { level: 9, x: 0, y: 0 }, { level: 0, x: -1, y: 0 }]) expect(placeOfTile(picture, tile)).toBeNull();
  });
});

describe('tileFrom', () => {
  it('opens the tile at its place and nothing else', async () => {
    const key = new Uint8Array(32).fill(7);
    const tiles = [{ level: 0, x: 0, y: 0 }, { level: 0, x: 1, y: 0 }];
    const locked = await Promise.all(tiles.map(async (tile, index) => lockTile(await tileKey(key, tile), tile, new Uint8Array([1, 2, index]))));
    const file = new Uint8Array([...locked[0], ...locked[1]]);
    const second = { start: locked[0].length, end: file.length };
    expect(await tileFrom(file, second, key, tiles[1])).toEqual(new Uint8Array([1, 2, 1]));
    expect(await tileFrom(file, second, key, tiles[0])).toBeNull();
    expect(await tileFrom(file.subarray(0, file.length - 1), second, key, tiles[1])).toBeNull();
  });
});

describe('estimatedBytes', () => {
  it('names the measured size of a large painted map', () => {
    expect(estimatedBytes({ width: 8192, height: 8192 }) / 1024 / 1024).toBeCloseTo(16, 0);
  });
});

describe('leftoverFiles', () => {
  const now = Date.parse('2026-12-24T12:00:00Z');
  const file = (path: string, storedAt: string) => ({ path, bytes: 1, storedAt });
  const map: MapPayload = { v: 1, title: 'a', folder: '', placeId: null, picture, grid: null, cell: null, north: 0, links: [] };
  const old = file('gone', '2026-12-23T11:00:00Z');

  it('names old files no map uses', () => {
    expect(leftoverFiles([old, file('file-0', '2026-12-01T00:00:00Z'), file('running', '2026-12-24T11:00:00Z')], [map], now)).toEqual(['gone']);
  });

  it('names nothing while a map can not be opened or a time can not be read', () => {
    expect(leftoverFiles([old], [map, null], now)).toEqual([]);
    expect(leftoverFiles([file('gone', 'soon')], [map], now)).toEqual([]);
  });
});
