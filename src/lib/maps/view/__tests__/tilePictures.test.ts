/** Loading a map's tiles (plan 09): bounded, retried, and ended with the vault */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { dropAllShared } from '../../../api/shared';
import { bytesToBase64 } from '../../../crypto/encoding';
import type { MapPicture } from '../../map';
import { lockTile, tileKey } from '../../tileKeys';
import { packPlan, type TileAt } from '../../tiles';
import { sourceOfMap } from '../scene';
import { openTilePictures, type TileParts } from '../tilePictures';

const size = { width: 5000, height: 1300 };
const key = new Uint8Array(32).fill(7);
const plan = packPlan(size);
const files = await Promise.all(
  plan.map(async (tiles) => {
    const locked = await Promise.all(tiles.map(async (tile, index) => lockTile(await tileKey(key, tile), tile, new Uint8Array([index + 1]))));
    const bytes = new Uint8Array(locked.reduce((sum, one) => sum + one.length, 0));
    let at = 0;
    for (const one of locked) {
      bytes.set(one, at);
      at += one.length;
    }
    return { bytes, lengths: locked.map((one) => one.length) };
  }),
);
const picture: MapPicture = { ...size, key: bytesToBase64(key), files: files.map(({ lengths }, index) => ({ path: String(index), lengths })) };

function setUp(kept = 100, load: TileParts['load'] = async (path) => files[Number(path)].bytes) {
  const loads: string[] = [];
  const closed = vi.fn();
  const onProblem = vi.fn();
  const onLoading = vi.fn();
  const parts: TileParts = {
    load: (path, signal) => {
      loads.push(path);
      return load(path, signal);
    },
    decode: async (bytes) => ({ width: bytes[0], height: 1, close: closed }),
    wait: async () => undefined,
  };
  return { loads, closed, onProblem, onLoading, pictures: openTilePictures(sourceOfMap(picture), { onChange: () => undefined, onLoading, onProblem, kept }, parts) };
}

const first = plan[0];
/** Opening tiles takes as long as the computer is busy: only the limit of the whole test ends the wait */
const soon = (check: () => void) => vi.waitFor(check, { timeout: 60_000 });
const there = (pictures: ReturnType<typeof setUp>['pictures'], tiles: readonly TileAt[]) => soon(() => expect(tiles.every((tile) => pictures.get(tile))).toBe(true));

describe('openTilePictures', () => {
  afterEach(() => vi.restoreAllMocks());

  it('loads a file once for all its tiles', async () => {
    const { pictures, loads } = setUp();
    pictures.want(first);
    await there(pictures, first);
    expect(loads).toEqual(['0']);
    expect(pictures.get(first[2])?.width).toBe(3);
  });

  it('keeps a bounded number of tiles, but always those on the screen', async () => {
    const { pictures, closed } = setUp(2);
    pictures.want(first);
    await there(pictures, first);
    expect(closed).not.toHaveBeenCalled();
    pictures.want(plan[1]);
    await there(pictures, plan[1]);
    expect(first.some((tile) => pictures.get(tile))).toBe(false);
  });

  it('tries again after a broken line', async () => {
    let tries = 0;
    const { pictures, onProblem } = setUp(100, async (path) => {
      if ((tries += 1) < 3) throw new Error('line');
      return files[Number(path)].bytes;
    });
    pictures.want([first[0]]);
    await there(pictures, [first[0]]);
    expect(onProblem).not.toHaveBeenCalled();
  });

  it('tells once of files that can not be opened, and shows the others', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { pictures, onProblem } = setUp(100, async (path) => (Number(path) < 2 ? new Uint8Array(5000) : files[Number(path)].bytes));
    pictures.want([first[0], plan[1][0], plan[2][0]]);
    await there(pictures, [plan[2][0]]);
    await soon(() => expect(onProblem).toHaveBeenCalledOnce());
    expect(pictures.get(first[0])).toBeNull();
  });

  it('tells at once that something is on its way, and when it is there or given up', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { pictures, onLoading } = setUp(100, async (path) => {
      if (path === '1') throw new Error('line');
      return files[Number(path)].bytes;
    });
    pictures.want([first[0]]);
    expect(onLoading.mock.calls).toEqual([[true]]);
    await soon(() => expect(onLoading.mock.calls).toEqual([[true], [false]]));
    pictures.want([first[0]]);
    expect(onLoading).toHaveBeenCalledTimes(2);
    pictures.want([plan[1][0]]);
    expect(onLoading).toHaveBeenLastCalledWith(true);
    await soon(() => expect(onLoading).toHaveBeenLastCalledWith(false));
    expect(onLoading).toHaveBeenCalledTimes(4);
  });

  it('loads a tile anew when it moved to another file, and shows the old one until then', async () => {
    const { pictures, loads, onProblem } = setUp();
    const [tile] = first;
    pictures.want([tile]);
    await there(pictures, [tile]);
    const old = pictures.get(tile);
    const second = new Uint8Array(32).fill(9);
    const locked = await lockTile(await tileKey(second, tile), tile, new Uint8Array([99]));
    files.push({ bytes: new Uint8Array(locked), lengths: [locked.length] });
    pictures.change({ keys: [bytesToBase64(second)], place: (other) => (other.level === tile.level && other.x === tile.x && other.y === tile.y ? { path: String(files.length - 1), start: 0, end: locked.length, key: 0 } : null) });
    expect(pictures.get(tile)).toBe(old);
    await soon(() => expect(pictures.get(tile)?.width).toBe(99));
    expect(loads).toHaveLength(2);
    expect(onProblem).not.toHaveBeenCalled();
  });

  it('ends when the vault is locked', async () => {
    const { pictures, closed, loads } = setUp();
    pictures.want([first[0]]);
    await there(pictures, [first[0]]);
    dropAllShared();
    expect(closed).toHaveBeenCalledOnce();
    expect(pictures.get(first[0])).toBeNull();
    pictures.want(plan[1]);
    expect(loads).toHaveLength(1);
  });
});
