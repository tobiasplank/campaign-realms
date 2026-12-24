/**
 * Maps (plan 09, phases 2 and 3): the encrypted payload of campaign content
 * of kind 'map' and its strict parser. Whoever may read the map gets its
 * key and with it every tile; fog (phase 4) keeps the key in the DM part.
 * Links a member must not see belong into the DM part as well, never here.
 */
import { BASE64, hasOnly, isInt, isObject, isOneOf, isText, isUuid, objectWith } from '../validate';
import { GRID_SHAPES, type MapGrid } from './grid';
import { LOCK_BYTES } from './tileKeys';
import { MAP_EDGE_MAX, packPlan } from './tiles';

export const MAP_LIMITS = { title: 120, folder: 60, linkLabel: 80, links: 200, tileBytes: 2 * 1024 * 1024 } as const;

export const GRID_COLORS = ['light', 'dark', 'gold'] as const;
/** Units a cell can be measured in; displays convert them (`formatMeasure`) */
export const CELL_UNITS = ['ft', 'mi'] as const;

export interface MapFile {
  /** Object path in the map bucket: `<uploader id>/<uuid>.bin` */
  path: string;
  /** Bytes of each locked tile, in the order of `packPlan` */
  lengths: number[];
}

export interface MapPicture {
  width: number;
  height: number;
  /** Base64 key the tile keys are derived from (`tileKeys.ts`) */
  key: string;
  files: MapFile[];
}

export interface MapGridSettings extends MapGrid {
  color: (typeof GRID_COLORS)[number];
  /** Percent */
  opacity: number;
  /** Players see the grid as well */
  shown: boolean;
}

export interface MapLink {
  id: string;
  x: number;
  y: number;
  /** Map it opens */
  mapId: string;
  label: string;
}

export interface MapPayload {
  v: 1;
  title: string;
  folder: string;
  /** Place of the world register the map shows */
  placeId: string | null;
  picture: MapPicture;
  grid: MapGridSettings | null;
  /** Real length of one cell; null while the scale is unknown */
  cell: { value: number; unit: (typeof CELL_UNITS)[number] } | null;
  /** Degrees the north is turned clockwise from the top */
  north: number;
  links: MapLink[];
}

const PATH = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.bin$/;
/** Path of a map file in its bucket: `<uploader id>/<uuid>.bin` */
export const isMapPath = (value: unknown): value is string => typeof value === 'string' && PATH.test(value);
const between = (value: unknown, min: number, max: number): value is number => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;

function parsePicture(value: unknown): MapPicture | null {
  const raw = objectWith(value, ['width', 'height', 'key', 'files']);
  if (!raw || !isInt(raw.width, 1, MAP_EDGE_MAX) || !isInt(raw.height, 1, MAP_EDGE_MAX)) return null;
  if (typeof raw.key !== 'string' || raw.key.length !== 44 || !BASE64.test(raw.key) || !Array.isArray(raw.files)) return null;
  const plan = packPlan({ width: raw.width, height: raw.height });
  if (raw.files.length !== plan.length) return null;
  const files: MapFile[] = [];
  for (const [index, entry] of raw.files.entries()) {
    const file = objectWith(entry, ['path', 'lengths']);
    if (!file || !isMapPath(file.path) || !Array.isArray(file.lengths)) return null;
    const lengths = file.lengths.filter((length): length is number => isInt(length, LOCK_BYTES + 1, MAP_LIMITS.tileBytes));
    if (lengths.length !== file.lengths.length || lengths.length !== plan[index].length) return null;
    files.push({ path: file.path, lengths });
  }
  if (new Set(files.map((file) => file.path)).size !== files.length) return null;
  return { width: raw.width, height: raw.height, key: raw.key, files };
}

function parseGrid(value: unknown): MapGridSettings | null {
  const raw = objectWith(value, ['shape', 'size', 'originX', 'originY', 'color', 'opacity', 'shown']);
  if (!raw || !isOneOf(GRID_SHAPES, raw.shape) || !isOneOf(GRID_COLORS, raw.color)) return null;
  if (!between(raw.size, 4, MAP_EDGE_MAX) || !between(raw.originX, -MAP_EDGE_MAX, MAP_EDGE_MAX) || !between(raw.originY, -MAP_EDGE_MAX, MAP_EDGE_MAX)) return null;
  if (!isInt(raw.opacity, 0, 100) || typeof raw.shown !== 'boolean') return null;
  return { shape: raw.shape, size: raw.size, originX: raw.originX, originY: raw.originY, color: raw.color, opacity: raw.opacity, shown: raw.shown };
}

function parseLink(value: unknown, picture: MapPicture): MapLink | null {
  const raw = objectWith(value, ['id', 'x', 'y', 'mapId', 'label']);
  if (!raw || !isUuid(raw.id) || !isUuid(raw.mapId) || !between(raw.x, 0, picture.width) || !between(raw.y, 0, picture.height) || !isText(raw.label, MAP_LIMITS.linkLabel)) return null;
  return { id: raw.id.toLowerCase(), x: raw.x, y: raw.y, mapId: raw.mapId.toLowerCase(), label: raw.label.trim() };
}

const KEYS = ['v', 'title', 'folder', 'placeId', 'picture', 'grid', 'cell', 'north', 'links'];

export function parseMap(value: unknown): MapPayload | null {
  if (!isObject(value) || value.v !== 1 || !hasOnly(value, KEYS)) return null;
  if (!isText(value.title, MAP_LIMITS.title) || !isText(value.folder, MAP_LIMITS.folder, 0)) return null;
  if (value.placeId !== null && !isUuid(value.placeId)) return null;
  const picture = parsePicture(value.picture);
  if (!picture || !between(value.north, 0, 359.99)) return null;
  const grid = value.grid === null ? null : parseGrid(value.grid);
  if (value.grid !== null && !grid) return null;
  let cell: MapPayload['cell'] = null;
  if (value.cell !== null) {
    const raw = objectWith(value.cell, ['value', 'unit']);
    if (!raw || !between(raw.value, 0.01, 100_000) || !isOneOf(CELL_UNITS, raw.unit)) return null;
    cell = { value: raw.value, unit: raw.unit };
  }
  if (!Array.isArray(value.links) || value.links.length > MAP_LIMITS.links) return null;
  const links: MapLink[] = [];
  for (const entry of value.links) {
    const link = parseLink(entry, picture);
    if (!link || links.some((other) => other.id === link.id)) return null;
    links.push(link);
  }
  return { v: 1, title: value.title.trim(), folder: value.folder.trim(), placeId: value.placeId === null ? null : value.placeId.toLowerCase(), picture, grid, cell, north: value.north, links };
}
