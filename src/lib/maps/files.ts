/**
 * The stored files of maps (plan 09, phase 2): where a tile stands in them,
 * how much room a picture will take and which files no map needs any more.
 */
import { LOCK_BYTES, openTile, tileKey } from './tileKeys';
import type { MapPayload, MapPicture } from './map';
import { PACK_SIDE, packPlan, type MapSize, type TileAt } from './tiles';

/** A stored map file as the campaign's file list names it */
export interface StoredMapFile {
  path: string;
  bytes: number;
  /** ISO time of the upload */
  storedAt: string;
}

/**
 * Bytes per pixel of a densely painted picture with all its zoom levels
 * (measured in phase 1: 16.8 MB for 8192 x 8192). Drawn maps take about a
 * tenth, so this is what a map takes at most in most cases.
 */
const PAINTED_BYTES_PER_PIXEL = 0.25;

export const estimatedBytes = ({ width, height }: MapSize): number => Math.ceil(width * height * PAINTED_BYTES_PER_PIXEL) + LOCK_BYTES * packPlan({ width, height }).flat().length;

/** File of a tile and where in it the tile stands; null for a tile the map doesn't have */
export function placeOfTile(picture: Pick<MapPicture, 'width' | 'height' | 'files'>, tile: TileAt): { path: string; start: number; end: number } | null {
  const plan = packPlan(picture);
  const index = plan.findIndex(
    ([first]) => first.level === tile.level && Math.floor(first.x / PACK_SIDE) === Math.floor(tile.x / PACK_SIDE) && Math.floor(first.y / PACK_SIDE) === Math.floor(tile.y / PACK_SIDE),
  );
  const at = plan[index]?.findIndex((other) => other.x === tile.x && other.y === tile.y) ?? -1;
  const file = picture.files[index];
  if (!file || at < 0) return null;
  const start = file.lengths.slice(0, at).reduce((sum, length) => sum + length, 0);
  return { path: file.path, start, end: start + file.lengths[at] };
}

/** The tile's picture out of its file, or null when the file doesn't belong to it */
export async function tileFrom(file: Uint8Array, place: { start: number; end: number }, mapKey: Uint8Array, tile: TileAt): Promise<Uint8Array | null> {
  if (place.end > file.length) return null;
  return openTile(await tileKey(mapKey, tile), tile, file.subarray(place.start, place.end));
}

/** An upload never takes this long; younger files may belong to one that still runs, in any browser */
export const LEFTOVER_AFTER_MS = 24 * 60 * 60 * 1000;

/**
 * Files of uploads that were broken off. `maps` holds every map of the
 * campaign; one that couldn't be opened is null, and then nothing counts as
 * left over, because the files may be its own.
 */
export function leftoverFiles(stored: readonly StoredMapFile[], maps: readonly (MapPayload | null)[], now: number): string[] {
  if (maps.some((map) => map === null)) return [];
  const used = new Set(maps.flatMap((map) => map?.picture.files.map((file) => file.path) ?? []));
  return stored.filter((file) => !used.has(file.path) && now - Date.parse(file.storedAt) > LEFTOVER_AFTER_MS).map((file) => file.path);
}
