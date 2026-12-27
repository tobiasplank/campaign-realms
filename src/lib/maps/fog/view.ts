/**
 * What the players of a group get of a map with fog (plan
 * 20261225_plan_map_fog.md, section 2): the payload of a view and its strict
 * parser. Two maps that differ only in what is hidden give the same view, so
 * nothing here names the map's size, its corner, its file list or the number
 * of hidden places. Positions count from the common shift. Pure.
 */
import { base64ToBytes, bytesToBase64 } from '../../crypto/encoding';
import { BASE64, isInt, isOneOf, isText, isUuid, objectWith } from '../../validate';
import { normalized } from '../grid';
import { FOG_LOOKS, isMapPath, MAP_LIMITS, parseCell, parseGrid, parsePlaces, SHIFT_MAX, type FogLook, type MapGridSettings, type MapPayload, type MapPlace } from '../map';
import { LOCK_BYTES } from '../tileKeys';
import { MAP_EDGE_MAX, TILE_EDGE, tileName, type TileAt } from '../tiles';
import { FOG_CELL, packedCells, shownCells, showsPoint, unpackedCells, type FogMask } from './mask';
import type { FogShift } from './viewTiles';

/** Tiles in one file of a view, fewer than on a whole map: groups often see little */
export const VIEW_FILE_TILES = 8;
/** Views with more files are packed anew by the next save */
export const VIEW_FILES_MAX = 200;
const LEVEL_MAX = 6;
export const KEYS_MAX = 100;
/** Keys are counted on when old ones go */
const KEY_NUMBER_MAX = 99_999;
/** Positions a view can name */
const EDGE = SHIFT_MAX * TILE_EDGE + MAP_EDGE_MAX;

export interface ViewFile {
  path: string;
  /** Number of the key of the head that locks it (`ViewHead.first`) */
  key: number;
  /** In the order they stand in the file */
  tiles: (TileAt & { length: number })[];
}

/** The uncovered cells and the box around them, counted from the common shift */
export interface ViewMask {
  left: number;
  top: number;
  columns: number;
  rows: number;
  /** 1 for cells that are seen, row by row */
  open: Uint8Array;
}

export interface MapViewPayload {
  v: 1;
  /** Which views belong to one map (`MapFog.sheet`) */
  sheet: string;
  /** The title of its own for players, otherwise the map's */
  title: string;
  look: FogLook;
  mask: ViewMask;
  files: ViewFile[];
  grid: MapGridSettings | null;
  cell: MapPayload['cell'];
  north: number;
  places: MapPlace[];
}

/** The box of what players see, or null when it is nothing */
export function viewMask(mask: FogMask, { x, y }: FogShift): ViewMask | null {
  const shown = shownCells(mask);
  let [left, top, right, bottom] = [mask.columns, mask.rows, -1, -1];
  shown.forEach((value, index) => {
    if (!value) return;
    const [column, row] = [index % mask.columns, Math.floor(index / mask.columns)];
    [left, top, right, bottom] = [Math.min(left, column), Math.min(top, row), Math.max(right, column), Math.max(bottom, row)];
  });
  if (right < 0) return null;
  const [columns, rows] = [right - left + 1, bottom - top + 1];
  const open = new Uint8Array(columns * rows);
  for (let row = 0; row < rows; row += 1) open.set(shown.subarray((top + row) * mask.columns + left, (top + row) * mask.columns + left + columns), row * columns);
  const side = TILE_EDGE / FOG_CELL;
  return { left: left + x * side, top: top + y * side, columns, rows, open };
}

/** Rounded, so that no trace of the way it was calculated stays in the last digits */
const rounded = (value: number): number => Math.round(value * 1000) / 1000 + 0;

/** The grid counted from the shift: its first cell lies at the view's corner, not at the map's */
export function viewGrid(grid: MapGridSettings, { x, y }: FogShift): MapGridSettings {
  const moved = normalized({ ...grid, originX: grid.originX + x * TILE_EDGE, originY: grid.originY + y * TILE_EDGE });
  return { ...grid, originX: rounded(moved.originX), originY: rounded(moved.originY) };
}

/** Marks in the seen area; `places` are those the group may read, others never come here */
export function viewPlaces(places: readonly MapPlace[], mask: FogMask, { x, y }: FogShift): MapPlace[] {
  const shown = shownCells(mask);
  return places
    .filter((place) => showsPoint(mask, shown, place))
    .map((place) => ({ ...place, x: rounded(place.x + x * TILE_EDGE), y: rounded(place.y + y * TILE_EDGE) }))
    .sort((a, b) => (a.id < b.id ? -1 : 1));
}

export const filesJson = (files: readonly ViewFile[]): unknown => files.map(({ path, key, tiles }) => ({ path, key, tiles: tiles.map(({ level, x, y, length }) => [level, x, y, length]) }));

/** What is sealed for the group */
export const viewJson = ({ mask, ...view }: MapViewPayload): unknown => ({
  ...view,
  mask: { left: mask.left, top: mask.top, columns: mask.columns, rows: mask.rows, open: bytesToBase64(packedCells(mask.open)) },
  files: filesJson(view.files),
});

const CELLS = MAP_EDGE_MAX / FOG_CELL;

function parseMask(value: unknown): ViewMask | null {
  const raw = objectWith(value, ['left', 'top', 'columns', 'rows', 'open']);
  const last = EDGE / FOG_CELL;
  if (!raw || !isInt(raw.left, 0, last) || !isInt(raw.top, 0, last) || !isInt(raw.columns, 1, CELLS) || !isInt(raw.rows, 1, CELLS)) return null;
  if (typeof raw.open !== 'string' || raw.open.length > CELLS * CELLS || !BASE64.test(raw.open)) return null;
  const open = unpackedCells(base64ToBytes(raw.open), raw.columns * raw.rows);
  return open && { left: raw.left, top: raw.top, columns: raw.columns, rows: raw.rows, open };
}

export function parseViewFiles(value: unknown): ViewFile[] | null {
  if (!Array.isArray(value) || value.length > VIEW_FILES_MAX) return null;
  const files: ViewFile[] = [];
  const [paths, names] = [new Set<string>(), new Set<string>()];
  for (const entry of value) {
    const raw = objectWith(entry, ['path', 'key', 'tiles']);
    if (!raw || !isMapPath(raw.path) || paths.has(raw.path) || !isInt(raw.key, 0, KEY_NUMBER_MAX) || !Array.isArray(raw.tiles) || raw.tiles.length < 1 || raw.tiles.length > VIEW_FILE_TILES) return null;
    paths.add(raw.path);
    const tiles: ViewFile['tiles'] = [];
    for (const numbers of raw.tiles as unknown[]) {
      if (!Array.isArray(numbers) || numbers.length !== 4) return null;
      const [level, x, y, length] = numbers as unknown[];
      if (!isInt(level, 0, LEVEL_MAX) || !isInt(x, 0, EDGE / TILE_EDGE) || !isInt(y, 0, EDGE / TILE_EDGE) || !isInt(length, LOCK_BYTES + 1, MAP_LIMITS.tileBytes)) return null;
      const name = tileName({ level, x, y });
      if (names.has(name)) return null;
      names.add(name);
      tiles.push({ level, x, y, length });
    }
    files.push({ path: raw.path, key: raw.key, tiles });
  }
  return files;
}

export function parseMapView(value: unknown): MapViewPayload | null {
  const raw = objectWith(value, ['v', 'sheet', 'title', 'look', 'mask', 'files', 'grid', 'cell', 'north', 'places']);
  if (!raw || raw.v !== 1 || !isUuid(raw.sheet) || !isText(raw.title, MAP_LIMITS.title) || !isOneOf(FOG_LOOKS, raw.look)) return null;
  const [mask, files, places] = [parseMask(raw.mask), parseViewFiles(raw.files), parsePlaces(raw.places, { width: EDGE, height: EDGE })];
  const [grid, cell] = [raw.grid === null ? null : parseGrid(raw.grid), raw.cell === null ? null : parseCell(raw.cell)];
  if (!mask || !files || !places || (raw.grid !== null && !grid) || (raw.cell !== null && !cell)) return null;
  if (typeof raw.north !== 'number' || !(raw.north >= 0 && raw.north < 360)) return null;
  return { v: 1, sheet: raw.sheet.toLowerCase(), title: raw.title.trim(), look: raw.look, mask, files, grid, cell, north: raw.north, places };
}

/** Players read this too, so it doesn't name the map: that would tell them there is more (campaign_map_fogs says it to DM roles) */
export interface ViewHead {
  v: 1;
  /** Number of the first key; those before it are gone, no picture uses them any more */
  first: number;
  /** Base64 keys of its pictures, oldest first; a new one starts when somebody leaves the group. The state is sealed with the last one there was when it was saved */
  keys: string[];
}

const KEY = /^[A-Za-z0-9+/]{43}=$/;

export function parseViewHead(value: unknown): ViewHead | null {
  const raw = objectWith(value, ['v', 'first', 'keys']);
  if (!raw || raw.v !== 1 || !isInt(raw.first, 0, KEY_NUMBER_MAX) || !Array.isArray(raw.keys) || raw.keys.length < 1 || raw.keys.length > KEYS_MAX) return null;
  const keys = raw.keys.filter((key): key is string => typeof key === 'string' && KEY.test(key));
  return keys.length === raw.keys.length && new Set(keys).size === keys.length ? { v: 1, first: raw.first, keys } : null;
}

/** The head after somebody left: a new last key, and none before `oldest`, the first a picture still uses. The last one so far stays, a save under way may use it. */
export function withNewKey({ first, keys }: ViewHead, oldest: number, key: string): ViewHead {
  const kept = keys.slice(Math.max(0, Math.min(oldest - first, keys.length - 1)));
  // So many left without a change that no picture uses the last key: it makes room, and `refreshViews` seals the state anew
  return { v: 1, first: first + keys.length - kept.length, keys: [...(kept.length < KEYS_MAX ? kept : kept.slice(0, -1)), key] };
}
