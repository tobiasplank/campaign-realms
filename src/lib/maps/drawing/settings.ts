/**
 * What belongs to a whole drawing (plan 20261224_plan_map_drawing.md,
 * section 3): title, size, ground, scale and grid. They stand in piece 0 with
 * a counter like every part, not in the head, because a change of the head
 * would show in what members can read of the campaign. They are changed
 * seldom and in one dialog, so they win or lose as a whole.
 */
import { isInt, isOneOf, isText, isUuid, objectWith } from '../../validate';
import { GRID_SHAPES } from '../grid';
import { CELL_UNITS, GRID_COLORS, HIDDEN_LIMITS, MAP_LIMITS, type MapPayload, type MapGridSettings } from '../map';
import { isWriter, STEP_MAX } from './merge';
import { CELLS_MAX, isAsset } from './parts';
import type { PlaceSpot } from './places';
import { parseTraces, type RoadTrace } from './traces';

export interface DrawingSettings {
  title: string;
  /** Left upper corner in cells; it moves when the map grows to that side, so no part has to */
  x: number;
  y: number;
  /** Cells */
  width: number;
  height: number;
  /** Material of the ground where nothing is painted */
  ground: string;
  cell: MapPayload['cell'];
  /** Place of the world register it shows; a finished map keeps that itself (marksStore.ts) */
  placeId?: string;
  /** Folder its finished map goes into; that keeps its own afterwards */
  folder?: string;
  /** What the finished map was painted from: its pixels for one cell, a digest of what is seen on it, and where its places stood when drawing and map last agreed (places.ts), and which roads of the map it made (roads.ts) */
  finished?: { pixels: number; digest: string; places?: PlaceSpot[]; roads?: RoadTrace[] };
  /** Whether its roads, paths and rivers are for travelling; missing: as its scale suggests (`isForTravel`) */
  travel?: boolean;
  /** Lines at whole cells */
  grid: Pick<MapGridSettings, 'shape' | 'color' | 'opacity' | 'shown'> | null;
}

export interface StampedSettings extends DrawingSettings {
  step: number;
  writer: string;
}

const FIELDS = ['title', 'x', 'y', 'width', 'height', 'ground', 'cell', 'grid', 'placeId', 'folder', 'finished', 'travel', 'step', 'writer'] as const;

function parseCell(value: unknown): DrawingSettings['cell'] {
  const raw = objectWith(value, ['value', 'unit']);
  return raw && typeof raw.value === 'number' && Number.isFinite(raw.value) && raw.value > 0 && raw.value <= 10_000 && isOneOf(CELL_UNITS, raw.unit) ? { value: raw.value, unit: raw.unit } : null;
}

const isOnMap = (value: unknown): value is number => typeof value === 'number' && value >= 0 && value <= CELLS_MAX;
function parseSpots(value: unknown): PlaceSpot[] | null {
  // As many as visible and hidden marks together
  if (!Array.isArray(value) || value.length > MAP_LIMITS.places + HIDDEN_LIMITS.places) return null;
  const spots: PlaceSpot[] = [];
  for (const entry of value) {
    const raw = objectWith(entry, ['nodeId', 'x', 'y']);
    if (!raw || !isUuid(raw.nodeId) || !isOnMap(raw.x) || !isOnMap(raw.y)) return null;
    spots.push({ nodeId: raw.nodeId.toLowerCase(), x: Math.round(raw.x * 1000) / 1000, y: Math.round(raw.y * 1000) / 1000 });
  }
  return spots;
}

const DIGEST = /^[A-Za-z0-9+/]{43}=$/;
function parseFinished(value: unknown): DrawingSettings['finished'] | null {
  const raw = objectWith(value, ['pixels', 'digest', 'places', 'roads']);
  if (!raw || !isInt(raw.pixels, 1, 1024) || typeof raw.digest !== 'string' || !DIGEST.test(raw.digest)) return null;
  const places = raw.places === undefined ? undefined : parseSpots(raw.places);
  const roads = raw.roads === undefined ? undefined : parseTraces(raw.roads);
  return places === null || roads === null ? null : { pixels: raw.pixels, digest: raw.digest, ...(places ? { places } : {}), ...(roads ? { roads } : {}) };
}

function parseGrid(value: unknown): DrawingSettings['grid'] {
  const raw = objectWith(value, ['shape', 'color', 'opacity', 'shown']);
  if (!raw || !isOneOf(GRID_SHAPES, raw.shape) || !isOneOf(GRID_COLORS, raw.color) || !isInt(raw.opacity, 0, 100) || typeof raw.shown !== 'boolean') return null;
  return { shape: raw.shape, color: raw.color, opacity: raw.opacity, shown: raw.shown };
}

export function parseSettings(value: unknown): StampedSettings | null {
  const raw = objectWith(value, FIELDS);
  if (!raw || !isText(raw.title, MAP_LIMITS.title) || !isAsset(raw.ground)) return null;
  if (!isInt(raw.x, -CELLS_MAX, CELLS_MAX) || !isInt(raw.y, -CELLS_MAX, CELLS_MAX) || !isInt(raw.width, 1, CELLS_MAX) || !isInt(raw.height, 1, CELLS_MAX)) return null;
  if (!isInt(raw.step, 1, STEP_MAX) || !isWriter(raw.writer)) return null;
  if (raw.placeId !== undefined && !isUuid(raw.placeId)) return null;
  if (raw.folder !== undefined && !isText(raw.folder, MAP_LIMITS.folder)) return null;
  if (raw.travel !== undefined && typeof raw.travel !== 'boolean') return null;
  const finished = raw.finished === undefined ? undefined : parseFinished(raw.finished);
  if (finished === null) return null;
  const [cell, grid] = [parseCell(raw.cell), parseGrid(raw.grid)];
  if ((cell === null && raw.cell !== null) || (grid === null && raw.grid !== null)) return null;
  return { title: raw.title.trim(), x: raw.x, y: raw.y, width: raw.width, height: raw.height, ground: raw.ground, cell, grid, ...(raw.placeId ? { placeId: raw.placeId.toLowerCase() } : {}), ...(raw.folder?.trim() ? { folder: raw.folder.trim() } : {}), ...(finished ? { finished } : {}), ...(raw.travel === undefined ? {} : { travel: raw.travel }), step: raw.step, writer: raw.writer };
}

/** Changed settings with the next counter, checked like received ones */
export function setSettings(current: StampedSettings | null, value: DrawingSettings, writer: string): StampedSettings {
  const settings = parseSettings({ ...value, step: (current?.step ?? 0) + 1, writer });
  if (!settings) throw new TypeError('drawing settings');
  return settings;
}

/** The newer of two states, the same one in every browser; `current` itself when both say the same */
export function joinSettings(current: StampedSettings | null, next: StampedSettings | null): StampedSettings | null {
  if (!next || !current) return current ?? next;
  if (next.step !== current.step) return next.step > current.step ? next : current;
  if (next.writer !== current.writer) return next.writer > current.writer ? next : current;
  // Only broken data gets here with two contents; both were parsed, so their fields stand in the same order
  return JSON.stringify(next) > JSON.stringify(current) ? next : current;
}
