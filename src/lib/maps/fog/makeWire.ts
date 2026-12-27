/** What page and worker tell each other when pictures of a view are made (make.worker.ts) */
import { isInt, objectWith } from '../../validate';
import { MAP_LIMITS } from '../map';
import { LOCK_BYTES } from '../tileKeys';
import type { TileAt } from '../tiles';
import type { LockedTile, MadeFile, MakeInput } from './make';

const TILE_MAX = 10_000;
const KEY_BYTES = 32;

function parseTile(value: unknown): TileAt | null {
  const raw = objectWith(value, ['level', 'x', 'y']);
  return raw && isInt(raw.level, 0, TILE_MAX) && isInt(raw.x, 0, TILE_MAX) && isInt(raw.y, 0, TILE_MAX) ? { level: raw.level, x: raw.x, y: raw.y } : null;
}

function listOf<T>(value: unknown, parse: (entry: unknown) => T | null): T[] | null {
  if (!Array.isArray(value)) return null;
  const list = value.map(parse).filter((entry) => entry !== null);
  return list.length === value.length ? list : null;
}

const isKey = (value: unknown): value is Uint8Array => value instanceof Uint8Array && value.length === KEY_BYTES;

function parseLocked(value: unknown): LockedTile | null {
  const raw = objectWith(value, ['tile', 'bytes']);
  const tile = raw && parseTile(raw.tile);
  return tile && raw.bytes instanceof Uint8Array ? { tile, bytes: raw.bytes } : null;
}

function parseOfView(value: unknown): MakeInput['ofView'][number] | null {
  const raw = objectWith(value, ['tile', 'bytes', 'key']);
  const locked = raw && parseLocked({ tile: raw.tile, bytes: raw.bytes });
  return locked && isKey(raw.key) ? { ...locked, key: raw.key } : null;
}

function parseWork(value: unknown): MakeInput['make'][number] | null {
  const raw = objectWith(value, ['tile', 'state']);
  const tile = raw && parseTile(raw.tile);
  return tile && (raw.state === 'open' || raw.state === 'partly') ? { tile, state: raw.state } : null;
}

export function parseMakeInput(value: unknown): MakeInput | null {
  const raw = objectWith(value, ['mask', 'shown', 'shift', 'mapKey', 'viewKey', 'make', 'keep', 'ofMap', 'ofView']);
  const mask = raw && objectWith(raw.mask, ['size', 'columns']);
  const size = mask && objectWith(mask.size, ['width', 'height']);
  const shift = raw && objectWith(raw.shift, ['x', 'y']);
  if (!raw || !mask || !size || !shift || !isInt(size.width, 1, TILE_MAX) || !isInt(size.height, 1, TILE_MAX) || !isInt(mask.columns, 1, TILE_MAX)) return null;
  if (!(raw.shown instanceof Uint8Array) || !isInt(shift.x, 0, TILE_MAX) || !isInt(shift.y, 0, TILE_MAX) || !isKey(raw.mapKey) || !isKey(raw.viewKey)) return null;
  const [make, keep, ofMap, ofView] = [listOf(raw.make, parseWork), listOf(raw.keep, parseTile), listOf(raw.ofMap, parseLocked), listOf(raw.ofView, parseOfView)];
  if (!make || !keep || !ofMap || !ofView) return null;
  return { mask: { size: { width: size.width, height: size.height }, columns: mask.columns }, shown: raw.shown, shift: { x: shift.x, y: shift.y }, mapKey: raw.mapKey, viewKey: raw.viewKey, make, keep, ofMap, ofView };
}

function parseMade(value: unknown): MadeFile | null {
  const raw = objectWith(value, ['tiles', 'bytes']);
  if (!raw || !(raw.bytes instanceof Uint8Array)) return null;
  const tiles = listOf(raw.tiles, (entry) => {
    const one = objectWith(entry, ['level', 'x', 'y', 'length']);
    const tile = one && parseTile({ level: one.level, x: one.x, y: one.y });
    return tile && isInt(one.length, LOCK_BYTES + 1, MAP_LIMITS.tileBytes) ? { ...tile, length: one.length } : null;
  });
  return tiles && { tiles, bytes: raw.bytes };
}

export const parseMadeFiles = (value: unknown): MadeFile[] | null => listOf(value, parseMade);
