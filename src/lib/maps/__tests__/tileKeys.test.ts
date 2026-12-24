import { describe, expect, it } from 'vitest';
import { LOCK_BYTES, lockTile, openTile, tileKey } from '../tileKeys';

const mapKey = new Uint8Array(32).fill(7);
const tile = { level: 0, x: 3, y: 4 };
const picture = new Uint8Array([1, 2, 3, 4, 5]);

describe('map tile keys', () => {
  it('opens a tile with its own key', async () => {
    const key = await tileKey(mapKey, tile);
    const locked = await lockTile(key, tile, picture);
    expect(locked).toHaveLength(picture.length + LOCK_BYTES);
    expect(await openTile(key, tile, locked)).toEqual(picture);
  });

  it('gives every tile and every map another key', async () => {
    const own = await tileKey(mapKey, tile);
    expect(own).toEqual(await tileKey(mapKey, tile));
    expect(own).not.toEqual(await tileKey(mapKey, { ...tile, x: 4 }));
    expect(own).not.toEqual(await tileKey(mapKey, { ...tile, level: 1 }));
    expect(own).not.toEqual(await tileKey(new Uint8Array(32).fill(8), tile));
    await expect(tileKey(new Uint8Array(16), tile)).rejects.toThrow();
  });

  it('refuses another tile, a swapped name and broken bytes', async () => {
    const key = await tileKey(mapKey, tile);
    const neighbour = { ...tile, x: 4 };
    const locked = await lockTile(key, tile, picture);
    expect(await openTile(await tileKey(mapKey, neighbour), tile, locked)).toBeNull();
    expect(await openTile(key, neighbour, locked)).toBeNull();
    expect(await openTile(key, tile, locked.subarray(0, 20))).toBeNull();
    const broken = locked.slice();
    broken[20] ^= 1;
    expect(await openTile(key, tile, broken)).toBeNull();
  });
});
