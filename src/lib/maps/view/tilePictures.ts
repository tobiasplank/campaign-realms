/**
 * The pictures of a map's tiles in the browser (plan 09, building plan 3):
 * loads the files the screen needs, opens their tiles and keeps a bounded
 * number of both. Opening a tile takes 1 to 4 ms and the browser decrypts and
 * decodes beside the page, so this needs no worker; one tile at a time
 * (`freeTurn`) keeps the page free.
 */
import { apiFetch } from '../../api/request';
import { onForgetShared } from '../../api/shared';
import { MAP_BUCKET } from '../../assets';
import { base64ToBytes } from '../../crypto/encoding';
import { freeTurn } from '../../crypto/turns';
import { tileFrom } from '../files';
import { tileName, type TileAt } from '../tiles';

/** Open maps hold their key: they end when the vault is locked */
const openMaps = new Set<() => void>();
onForgetShared(() => {
  for (const close of [...openMaps]) close();
});

/** Files on their way at the same time */
const AT_ONCE = 3;
/** Locked files kept to open further tiles without asking again; the browser's own cache has them longer */
const FILE_BYTES_KEPT = 24 * 1024 * 1024;
const RETRY_AFTER_MS = 4000;
const TRIES = 4;

/** Where the tiles of what is shown stand */
export interface TileSource {
  /** Base64 */
  keys: readonly string[];
  /** Null for a tile it doesn't have; `key` counts in `keys` */
  place: (tile: TileAt) => { path: string; start: number; end: number; key: number } | null;
}

export interface TilePictures {
  /** The tile's picture if it is there; after `change` the old one until the new one arrived */
  get: (tile: TileAt) => ImageBitmap | null;
  /** What the screen needs now, most important first; what was asked before and isn't here is no longer loaded */
  want: (tiles: readonly TileAt[]) => void;
  /** More or less was uncovered: tiles that moved to another file are loaded anew */
  change: (source: TileSource) => void;
  close: () => void;
}

export interface TileParts {
  load: (path: string, signal: AbortSignal) => Promise<Uint8Array>;
  decode: (picture: Uint8Array) => Promise<ImageBitmap>;
  wait: (ms: number) => Promise<void>;
}

const PARTS: TileParts = {
  load: async (path, signal) => {
    const response = await apiFetch(`/api/assets/${MAP_BUCKET}/${path}`, { signal });
    if (!response.ok) throw new Error(`status ${response.status}`);
    return new Uint8Array(await response.arrayBuffer());
  },
  decode: (picture) => createImageBitmap(new Blob([picture.slice().buffer])),
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/** Keeps the entries used last; `drop` is told what goes */
class Recent<T> {
  readonly #entries = new Map<string, T>();

  get(name: string): T | undefined {
    const value = this.#entries.get(name);
    if (value === undefined) return undefined;
    this.#entries.delete(name);
    this.#entries.set(name, value);
    return value;
  }

  take(name: string): T | undefined {
    const value = this.#entries.get(name);
    this.#entries.delete(name);
    return value;
  }

  set(name: string, value: T): void {
    this.#entries.set(name, value);
  }

  /** Takes the oldest entries away while there are too many; `keep` names those that stay */
  trim(tooMany: (values: readonly T[]) => boolean, keep: (name: string) => boolean, drop: (value: T) => void): void {
    for (const [name, value] of [...this.#entries]) {
      if (!tooMany([...this.#entries.values()])) return;
      if (keep(name)) continue;
      this.#entries.delete(name);
      drop(value);
    }
  }

  clear(drop: (value: T) => void): void {
    for (const value of this.#entries.values()) drop(value);
    this.#entries.clear();
  }
}

export interface TileOptions {
  /** Called when a picture arrived, so the map is drawn again */
  onChange: () => void;
  /** Called when parts of what is on the screen start to be on their way, and when nothing is any more */
  onLoading?: (loading: boolean) => void;
  /** Called once when tiles stay away: a file is gone, may not be read or doesn't belong to the map */
  onProblem: () => void;
  /** Tiles kept open; each takes about 1 MB */
  kept: number;
}

export function openTilePictures(first: TileSource, { onChange, onLoading, onProblem, kept }: TileOptions, parts: TileParts = PARTS): TilePictures {
  let source = first;
  let keys = source.keys.map(base64ToBytes);
  const stop = new AbortController();
  const pictures = new Recent<{ bitmap: ImageBitmap; from: string }>();
  const files = new Recent<Uint8Array>();
  /** Wanted tiles by file, in the order of their importance */
  let wanted = new Map<string, TileAt[]>();
  let names = new Set<string>();
  const busy = new Set<string>();
  /** Files that failed for good */
  const lost = new Set<string>();

  const isHere = (tile: TileAt): boolean => {
    const place = source.place(tile);
    return place !== null && pictures.get(tileName(tile))?.from === `${place.path} ${place.start}`;
  };
  const missing = (path: string, tiles: readonly TileAt[]) => !lost.has(path) && tiles.some((tile) => !isHere(tile));
  let loading = false;
  const tellLoading = () => {
    const now = [...wanted].some(([path, tiles]) => missing(path, tiles));
    if (now === loading) return;
    loading = now;
    onLoading?.(now);
  };

  const close = () => {
    stop.abort();
    openMaps.delete(close);
    pictures.clear(({ bitmap }) => bitmap.close());
    files.clear(() => undefined);
    for (const key of keys) key.fill(0);
  };
  openMaps.add(close);

  const fileOf = async (path: string): Promise<Uint8Array> => {
    const there = files.get(path);
    if (there) return there;
    for (let tries = 1; ; tries += 1) {
      try {
        const bytes = await parts.load(path, stop.signal);
        files.set(path, bytes);
        files.trim((all) => all.reduce((sum, file) => sum + file.length, 0) > FILE_BYTES_KEPT, (name) => name === path, () => undefined);
        return bytes;
      } catch (err) {
        if (stop.signal.aborted || tries >= TRIES) throw err;
        await parts.wait(RETRY_AFTER_MS * tries);
        if (stop.signal.aborted) throw err;
      }
    }
  };

  /** Opens what is wanted of a file; asked anew for every tile, because the screen may have moved on */
  const openFile = async (path: string): Promise<void> => {
    const bytes = await fileOf(path);
    for (;;) {
      const tile = wanted.get(path)?.find((candidate) => !isHere(candidate));
      if (!tile || stop.signal.aborted) return;
      const now = source;
      const place = now.place(tile);
      // It moved to another file meanwhile
      if (place?.path !== path) return;
      const opened = await tileFrom(bytes, place, keys[place.key], tile);
      if (!opened && now !== source) continue;
      if (!opened) throw new Error('tile');
      const bitmap = await parts.decode(opened);
      if (stop.signal.aborted) {
        bitmap.close();
        return;
      }
      pictures.take(tileName(tile))?.bitmap.close();
      pictures.set(tileName(tile), { bitmap, from: `${place.path} ${place.start}` });
      pictures.trim((all) => all.length > kept, (name) => names.has(name), (old) => old.bitmap.close());
      onChange();
      tellLoading();
      await freeTurn();
    }
  };

  const next = () => {
    if (stop.signal.aborted) return;
    for (const [path, tiles] of wanted) {
      if (busy.size >= AT_ONCE) return;
      if (busy.has(path) || !missing(path, tiles)) continue;
      busy.add(path);
      openFile(path)
        .catch((err: unknown) => {
          // Files of a view go when it changes; nobody misses them
          if (stop.signal.aborted || !wanted.has(path)) return;
          console.error('[maps] Loading a part of the map failed:', err instanceof Error ? err.name : 'unknown');
          if (lost.size === 0) onProblem();
          lost.add(path);
        })
        .finally(() => {
          busy.delete(path);
          if (stop.signal.aborted) return;
          tellLoading();
          next();
        });
    }
  };

  let asked: readonly TileAt[] = [];
  const want = (tiles: readonly TileAt[]) => {
    asked = tiles;
    wanted = new Map();
    names = new Set(tiles.map(tileName));
    for (const tile of tiles) {
      const path = source.place(tile)?.path;
      if (path) wanted.set(path, [...(wanted.get(path) ?? []), tile]);
    }
    tellLoading();
    next();
  };
  return {
    get: (tile) => pictures.get(tileName(tile))?.bitmap ?? null,
    want,
    change: (now) => {
      if (stop.signal.aborted) return;
      const old = keys;
      source = now;
      keys = now.keys.map(base64ToBytes);
      for (const key of old) key.fill(0);
      want(asked);
    },
    close,
  };
}
