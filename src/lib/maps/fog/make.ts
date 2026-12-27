/**
 * Makes the pictures of a view (plan 20261225_plan_map_fog.md, section 2):
 * from the locked tiles of the map and of the view so far to new locked
 * files. Runs in the worker (make.worker.ts) and, where none starts, on the
 * page. Works from the coarsest tile down and lets pixels go as soon as the
 * tile above is made, so a phone never holds more than a few of them.
 */
import { lockTile, openTile, tileKey } from '../tileKeys';
import { childrenOf, tileName, type TileAt } from '../tiles';
import { burnt, halved, type TilePixels } from './burn';
import type { FogMask } from './mask';
import { VIEW_FILE_TILES } from './view';
import { mapTile, type FogShift, type FogWork } from './viewTiles';

/** Files are filled up to steps of this size, so that theirs tells little about what is uncovered */
const FILE_STEP = 64 * 1024;

export interface LockedTile {
  tile: TileAt;
  bytes: Uint8Array;
}

export interface MakeInput {
  /** Size and columns of the mask; `shown` are the cells players get (`shownCells`) */
  mask: Pick<FogMask, 'size' | 'columns'>;
  shown: Uint8Array;
  shift: FogShift;
  /** Key of the map's picture and the key of the view everything is locked with from now on */
  mapKey: Uint8Array;
  viewKey: Uint8Array;
  make: FogWork['make'];
  /** Tiles that stay as they are but move to a new file */
  keep: TileAt[];
  /** Tiles of level 0 of the map, by their name there */
  ofMap: LockedTile[];
  /** Tiles of the view so far that are needed, each with its key */
  ofView: (LockedTile & { key: Uint8Array })[];
}

export interface MadeFile {
  tiles: (TileAt & { length: number })[];
  bytes: Uint8Array;
}

export interface TileCodec {
  decode: (picture: Uint8Array) => Promise<TilePixels>;
  encode: (pixels: TilePixels) => Promise<Uint8Array>;
  random: (bytes: Uint8Array) => void;
}

/** Eight tiles a file; the rest of its last step is noise, as locked tiles look */
export function packFiles(tiles: readonly LockedTile[], random: TileCodec['random']): MadeFile[] {
  const files: MadeFile[] = [];
  for (let start = 0; start < tiles.length; start += VIEW_FILE_TILES) {
    const some = tiles.slice(start, start + VIEW_FILE_TILES);
    const length = some.reduce((sum, { bytes }) => sum + bytes.length, 0);
    const bytes = new Uint8Array(Math.ceil(length / FILE_STEP) * FILE_STEP);
    let at = 0;
    for (const one of some) {
      bytes.set(one.bytes, at);
      at += one.bytes.length;
    }
    random(bytes.subarray(length));
    files.push({ tiles: some.map(({ tile, bytes: { length } }) => ({ ...tile, length })), bytes });
  }
  return files;
}

export async function makeFiles({ mask, shown, shift, mapKey, viewKey, make, keep, ofMap, ofView }: MakeInput, { decode, encode, random }: TileCodec): Promise<MadeFile[]> {
  const making = new Map(make.map((one) => [tileName(one.tile), one]));
  const stored = new Map(ofView.map((one) => [tileName(one.tile), one]));
  const source = new Map(ofMap.map((one) => [tileName(one.tile), one]));
  const locked: LockedTile[] = [];
  const lock = async (tile: TileAt, picture: Uint8Array) => void locked.push({ tile, bytes: await lockTile(await tileKey(viewKey, tile), tile, picture) });
  const opened = async (from: LockedTile, key: Uint8Array): Promise<Uint8Array> => {
    const picture = await openTile(await tileKey(key, from.tile), from.tile, from.bytes);
    if (!picture) throw new Error('tile of another map');
    return picture;
  };

  /** Pixels of a tile players get; made and locked on the way when it is a new one. `needed` is false when nobody reads them. */
  const pixelsOf = async (tile: TileAt, needed: boolean): Promise<TilePixels | null> => {
    const name = tileName(tile);
    const work = making.get(name);
    if (!work) {
      const have = stored.get(name);
      return have && needed ? decode(await opened(have, have.key)) : null;
    }
    making.delete(name);
    if (tile.level > 0) {
      const children: (TilePixels | null)[] = [];
      for (const child of childrenOf(tile)) children.push(await pixelsOf(child, true));
      const pixels = halved(children);
      await lock(tile, await encode(pixels));
      return pixels;
    }
    const at = mapTile(tile, shift);
    const from = source.get(tileName(at));
    if (!from) throw new Error('tile of the map missing');
    const picture = await opened(from, mapKey);
    if (work.state === 'open') {
      // Nothing to hide: the same picture, without losing quality a second time
      await lock(tile, picture);
      return needed ? decode(picture) : null;
    }
    const pixels = burnt(await decode(picture), { size: mask.size, columns: mask.columns }, shown, at);
    await lock(tile, await encode(pixels));
    return pixels;
  };

  for (const { tile } of [...make].sort((a, b) => b.tile.level - a.tile.level)) if (making.has(tileName(tile))) await pixelsOf(tile, false);
  for (const tile of keep) {
    const have = stored.get(tileName(tile));
    if (!have) throw new Error('tile of the view missing');
    await lock(tile, await opened(have, have.key));
  }
  // Neighbours in one file: whoever looks at one mostly needs the other
  locked.sort((a, b) => a.tile.level - b.tile.level || (a.tile.y >> 1) - (b.tile.y >> 1) || (a.tile.x >> 2) - (b.tile.x >> 2) || a.tile.y - b.tile.y || a.tile.x - b.tile.x);
  return packFiles(locked, random);
}

/** Tiles of the view so far whose pixels or bytes `makeFiles` asks for */
export function tilesNeeded(make: FogWork['make'], keep: readonly TileAt[]): Set<string> {
  const making = new Set(make.map(({ tile }) => tileName(tile)));
  const needed = new Set(keep.map(tileName));
  for (const { tile } of make) if (tile.level > 0) for (const child of childrenOf(tile)) if (!making.has(tileName(child))) needed.add(tileName(child));
  return needed;
}
