/**
 * Maps (plan 09, phases 2 and 3): the encrypted payload of campaign content
 * of kind 'map' and its strict parser. Whoever may read the map gets its
 * key and with it every tile; with fog on it that is DM roles only, and
 * players get views of their own (fog/view.ts).
 * Places and links players must not know stand in the DM part
 * (kind 'map_secret'), never here; `marks.ts` parts them.
 */
import { BASE64, hasOnly, isInt, isObject, isOneOf, isText, isUuid, objectWith } from '../validate';
import { isAudienceKey } from '../wiki/doc';
import { GRID_SHAPES, SIZE_MIN, STRETCH_MAX, STRETCH_MIN, type MapGrid } from './grid';
import { LOCK_BYTES } from './tileKeys';
import { hasRoads, parseRoads, type RoadsPart } from './network/roads';
import { MAP_EDGE_MAX, packPlan, type MapSize } from './tiles';

export const MAP_LIMITS = { title: 120, folder: 60, linkLabel: 80, links: 200, places: 300, tileBytes: 2 * 1024 * 1024 } as const;
/**
 * `MAP_LIMITS` counts visible and hidden marks together (`tooManyMarks`). The DM part holds twice as many: two DM
 * roles adding marks at the same time can pass the limit, and hiding must still find room for every mark.
 */
export const HIDDEN_LIMITS = { links: 2 * MAP_LIMITS.links, places: 2 * MAP_LIMITS.places } as const;

export const GRID_COLORS = ['light', 'dark', 'gold'] as const;
/** Units a cell can be measured in; displays convert them (`formatMeasure`) */
export const CELL_UNITS = ['ft', 'mi'] as const;
/** Real length of one cell */
export const [CELL_MIN, CELL_MAX] = [0.01, 100_000];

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
  /** Dashed instead of solid lines */
  dashed?: true;
  /** Diagonals of squares are measured as long as they are instead of as one cell */
  exact?: true;
}

export interface MapLink {
  id: string;
  x: number;
  y: number;
  /** Map it opens */
  mapId: string;
  label: string;
}

/** A place of the world register on the map; name, picture and text come from there */
export interface MapPlace {
  id: string;
  x: number;
  y: number;
  /** World node; a map shows a place once */
  nodeId: string;
  /** The place has a map of its own; readers who can't see it learn that there is one (set by `reconcileMapMarks`) */
  ownMap?: true;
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
  /** Places players know; missing when there are none */
  places?: MapPlace[];
  /** Roads and waterways players know (plan 10); missing when there are none */
  roads?: RoadsPart;
  /** Audience key of the parties and characters who see it, when not everyone does */
  audience?: string;
  /** Fog lies on it: only DM roles read this map, every group sees a view of its own (fog/) */
  fog?: MapFog;
}

export const FOG_LOOKS = ['clouds', 'parchment'] as const;
export type FogLook = (typeof FOG_LOOKS)[number];

export interface MapFog {
  /** Base64 key of the fogs; not the picture's, which changes with a new picture */
  key: string;
  /** The same in all views of this map, so that somebody in two groups sees them as one; tells nothing else */
  sheet: string;
  /** Tiles the views are moved by, so that their numbers don't tell where on the map something lies */
  shift: { x: number; y: number };
  /** Title for players; without one they read the map's */
  title?: string;
  look: FogLook;
}

/** What only DM roles know of a map, one row per map */
export interface MapSecretPayload {
  v: 1;
  mapId: string;
  /** Place the whole map shows, while players must not know it */
  placeId: string | null;
  places: MapPlace[];
  links: MapLink[];
  /** Roads and waterways only DM roles know, and bridges at them; missing when there are none */
  roads?: RoadsPart;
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

export function parseGrid(value: unknown): MapGridSettings | null {
  const raw = objectWith(value, ['shape', 'size', 'originX', 'originY', 'color', 'opacity', 'shown', 'stretch', 'dashed', 'exact']);
  if (!raw || !isOneOf(GRID_SHAPES, raw.shape) || !isOneOf(GRID_COLORS, raw.color)) return null;
  if (!between(raw.size, SIZE_MIN, MAP_EDGE_MAX) || !between(raw.originX, -MAP_EDGE_MAX, MAP_EDGE_MAX) || !between(raw.originY, -MAP_EDGE_MAX, MAP_EDGE_MAX)) return null;
  if (!isInt(raw.opacity, 0, 100) || typeof raw.shown !== 'boolean') return null;
  if ((raw.stretch !== undefined && !between(raw.stretch, STRETCH_MIN, STRETCH_MAX)) || (raw.dashed !== undefined && raw.dashed !== true) || (raw.exact !== undefined && raw.exact !== true)) return null;
  return {
    shape: raw.shape,
    size: raw.size,
    originX: raw.originX,
    originY: raw.originY,
    color: raw.color,
    opacity: raw.opacity,
    shown: raw.shown,
    ...(raw.stretch === undefined ? {} : { stretch: raw.stretch }),
    ...(raw.dashed ? { dashed: true as const } : {}),
    ...(raw.exact ? { exact: true as const } : {}),
  };
}

export function parseCell(value: unknown): MapPayload['cell'] {
  const raw = objectWith(value, ['value', 'unit']);
  return raw && between(raw.value, CELL_MIN, CELL_MAX) && isOneOf(CELL_UNITS, raw.unit) ? { value: raw.value, unit: raw.unit } : null;
}

function parseLink(value: unknown, picture: MapSize): MapLink | null {
  const raw = objectWith(value, ['id', 'x', 'y', 'mapId', 'label']);
  if (!raw || !isUuid(raw.id) || !isUuid(raw.mapId) || !between(raw.x, 0, picture.width) || !between(raw.y, 0, picture.height) || !isText(raw.label, MAP_LIMITS.linkLabel)) return null;
  return { id: raw.id.toLowerCase(), x: raw.x, y: raw.y, mapId: raw.mapId.toLowerCase(), label: raw.label.trim() };
}

function parsePlace(value: unknown, picture: MapSize): MapPlace | null {
  const raw = objectWith(value, ['id', 'x', 'y', 'nodeId', 'ownMap']);
  if (!raw || !isUuid(raw.id) || !isUuid(raw.nodeId) || (raw.ownMap !== undefined && raw.ownMap !== true) || !between(raw.x, 0, picture.width) || !between(raw.y, 0, picture.height)) return null;
  return { id: raw.id.toLowerCase(), x: raw.x, y: raw.y, nodeId: raw.nodeId.toLowerCase(), ...(raw.ownMap ? { ownMap: true as const } : {}) };
}

/** A list without two entries of the same key, or null */
function parseList<T>(value: unknown, max: number, parse: (entry: unknown) => T | null, keysOf: (entry: T) => string[]): T[] | null {
  if (!Array.isArray(value) || value.length > max) return null;
  const list: T[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    const parsed = parse(entry);
    if (!parsed || keysOf(parsed).some((key) => seen.has(key))) return null;
    for (const key of keysOf(parsed)) seen.add(key);
    list.push(parsed);
  }
  return list;
}

const parseLinks = (value: unknown, size: MapSize, max: number = MAP_LIMITS.links) => parseList(value, max, (entry) => parseLink(entry, size), (link) => [link.id]);
export const parsePlaces = (value: unknown, size: MapSize, max: number = MAP_LIMITS.places) => parseList(value, max, (entry) => parsePlace(entry, size), (place) => [place.id, place.nodeId]);

/** As many places as the largest map has tiles in a row, four times over */
export const SHIFT_MAX = 64;

function parseFog(value: unknown): MapFog | null {
  const raw = objectWith(value, ['key', 'sheet', 'shift', 'title', 'look']);
  const shift = raw && objectWith(raw.shift, ['x', 'y']);
  if (!raw || !shift || !isInt(shift.x, 0, SHIFT_MAX - 1) || !isInt(shift.y, 0, SHIFT_MAX - 1) || !isOneOf(FOG_LOOKS, raw.look) || !isUuid(raw.sheet)) return null;
  if (typeof raw.key !== 'string' || raw.key.length !== 44 || !BASE64.test(raw.key) || (raw.title !== undefined && !isText(raw.title, MAP_LIMITS.title))) return null;
  return { key: raw.key, sheet: raw.sheet.toLowerCase(), shift: { x: shift.x, y: shift.y }, ...(raw.title === undefined ? {} : { title: raw.title.trim() }), look: raw.look };
}

const KEYS = ['v', 'title', 'folder', 'placeId', 'picture', 'grid', 'cell', 'north', 'links', 'places', 'roads', 'audience', 'fog'];

export function parseMap(value: unknown): MapPayload | null {
  if (!isObject(value) || value.v !== 1 || !hasOnly(value, KEYS)) return null;
  if (!isText(value.title, MAP_LIMITS.title) || !isText(value.folder, MAP_LIMITS.folder, 0)) return null;
  if (value.placeId !== null && !isUuid(value.placeId)) return null;
  const picture = parsePicture(value.picture);
  if (!picture || !between(value.north, 0, 359.99)) return null;
  const grid = value.grid === null ? null : parseGrid(value.grid);
  if (value.grid !== null && !grid) return null;
  const cell = value.cell === null ? null : parseCell(value.cell);
  if (value.cell !== null && !cell) return null;
  const links = parseLinks(value.links, picture);
  const places = value.places === undefined ? [] : parsePlaces(value.places, picture);
  if (!links || !places || (value.audience !== undefined && !isAudienceKey(value.audience))) return null;
  const roads = value.roads === undefined ? undefined : parseRoads(value.roads, 'map');
  if (roads === null) return null;
  const fog = value.fog === undefined ? null : parseFog(value.fog);
  // With an audience the automat would show the whole map to its group
  if (value.fog !== undefined && (!fog || value.audience !== undefined)) return null;
  return { v: 1, title: value.title.trim(), folder: value.folder.trim(), placeId: value.placeId === null ? null : value.placeId.toLowerCase(), picture, grid, cell, north: value.north, links, ...(places.length > 0 ? { places } : {}), ...(hasRoads(roads) ? { roads } : {}), ...(isAudienceKey(value.audience) ? { audience: value.audience } : {}), ...(fog ? { fog } : {}) };
}

/** Its marks may lie anywhere a map can reach: the size stands in the map only */
const ANYWHERE: MapSize = { width: MAP_EDGE_MAX, height: MAP_EDGE_MAX };

export function parseMapSecret(value: unknown): MapSecretPayload | null {
  const raw = objectWith(value, ['v', 'mapId', 'placeId', 'places', 'links', 'roads']);
  if (!raw || raw.v !== 1 || !isUuid(raw.mapId) || (raw.placeId !== null && !isUuid(raw.placeId))) return null;
  const places = parsePlaces(raw.places, ANYWHERE, HIDDEN_LIMITS.places);
  const links = parseLinks(raw.links, ANYWHERE, HIDDEN_LIMITS.links);
  const roads = raw.roads === undefined ? undefined : parseRoads(raw.roads, 'secret');
  if (!places || !links || roads === null) return null;
  return { v: 1, mapId: raw.mapId.toLowerCase(), placeId: raw.placeId === null ? null : raw.placeId.toLowerCase(), places, links, ...(hasRoads(roads) ? { roads } : {}) };
}
