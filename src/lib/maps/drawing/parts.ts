/**
 * The parts of a drawn map (plan 20261224_plan_map_drawing.md, section 2) and
 * their strict parser: one for the editor, the live channel, storage and the
 * assistant. A drawing is a set of parts, never a picture.
 *
 * All positions and sizes are cells of the map, never pixels, so the same
 * numbers count at every zoom. A drawing is known to DM roles only; what the
 * players' picture may show comes from `visible.ts`.
 */
import { isAiStage, type AiStage } from '../../campaignContent/aiMark';
import { isInt, isOneOf, isText, isUuid, objectWith } from '../../validate';
import { wallCount, type CellPoint, type Corner, type Outline } from './outline';

/** Longest side of a map in cells */
export const CELLS_MAX = 2000;

export const DRAWING_LIMITS = { parts: 10_000, points: 1000, cuts: 100, cutPoints: 1000, openings: 60, name: 80, text: 200, order: 1_000_000, shownIn: 20 } as const;

interface PartBase {
  /** Random, without a time (`crypto.randomUUID`) */
  id: string;
  /** Drawn later, so it lies on top of parts of the same kind; equal numbers go by id */
  order: number;
  /** Players never learn of it, not even that something is missing */
  secret?: true;
  /** Parts with the same id are picked together */
  group?: string;
  /** Can't be moved by accident */
  locked?: true;
  ai?: AiStage;
}

/** One stroke of the eraser */
export interface Cut {
  points: CellPoint[];
  width: number;
  /** Percent of the width that fades out */
  soft: number;
}

/**
 * What was rubbed out of a stroke or an area belongs to it and is never a
 * part of its own (`rubOut`): it moves with it, and it is hidden from players
 * exactly when the whole part is. So nothing that was rubbed out comes back.
 */
interface Erasable extends PartBase {
  cuts?: Cut[];
}

/** One stroke of the brush */
export interface StrokePart extends Erasable {
  kind: 'stroke';
  material: string;
  points: CellPoint[];
  width: number;
  /** Percent */
  opacity: number;
  /** Percent of the width that fades out */
  soft: number;
}

export interface AreaPart extends Erasable {
  kind: 'area';
  material: string;
  outline: Outline;
  soft: number;
}

export const LINE_KINDS = ['river', 'road', 'path', 'wall', 'fence'] as const;
export interface LinePart extends PartBase {
  kind: 'line';
  line: (typeof LINE_KINDS)[number];
  material: string;
  points: CellPoint[];
  width: number;
}

export const OPENING_KINDS = ['passage', 'door', 'gate', 'window'] as const;
export interface RoomOpening {
  /** Random; the counter of its `secret` goes by it (merge.ts) */
  id: string;
  kind: (typeof OPENING_KINDS)[number];
  /** Wall it sits in: from this corner to the next one; 0 in an oval */
  wall: number;
  /** Its middle along the wall, from 0 to 1 (`wallSpot`) */
  at: number;
  width: number;
  /** Players see plain wall */
  secret?: true;
}

export interface RoomPart extends PartBase {
  kind: 'room';
  name: string;
  outline: Outline;
  wall: string;
  floor: string;
  /** Percent */
  decay: number;
  openings: RoomOpening[];
}

/** What stands in a hidden room or reaches into one is missing on the players' map until a DM shows it all the same (visible.ts) */
interface Holdable extends PartBase {
  /** Ids of the hidden rooms it is shown in. One hidden later is not among them, so the question comes anew. */
  shownIn?: string[];
}

export interface ObjectPart extends Holdable {
  kind: 'object';
  asset: string;
  /** Its middle */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Degrees clockwise */
  turn: number;
  mirrored?: true;
}

export interface LabelPart extends Holdable {
  kind: 'label';
  text: string;
  x: number;
  y: number;
  size: number;
  turn: number;
}

/** A place of the world register. Whether players see it follows from the register, so it is never `secret` itself. */
export interface PlacePart extends Holdable {
  kind: 'place';
  nodeId: string;
  x: number;
  y: number;
  secret?: never;
}

export type DrawingPart = StrokePart | AreaPart | LinePart | RoomPart | ObjectPart | LabelPart | PlacePart;

/** Id and version of a material or object of the app, e.g. `oak-table@1`; old drawings keep their version */
const ASSET = /^[a-z0-9]+(?:-[a-z0-9]+)*@[1-9]\d{0,2}$/;
export const isAsset = (value: unknown): value is string => typeof value === 'string' && value.length <= 64 && ASSET.test(value);

/** Thousandths of a cell are finer than any screen shows and keep the stored numbers short */
const rounded = (value: number): number => Math.round(value * 1000) / 1000 + 0;
const number = (value: unknown, min: number, max: number): number | null => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) return null;
  return rounded(value);
};
/** Parts may reach past the edge of the map */
const place = (value: unknown) => number(value, -CELLS_MAX, 2 * CELLS_MAX);
const length = (value: unknown) => number(value, 0.01, CELLS_MAX);
const angle = (value: unknown) => {
  const turn = number(value, 0, 360);
  // Also what rounding makes a full turn
  return turn === null ? null : turn % 360;
};
const isPercent = (value: unknown): value is number => isInt(value, 0, 100);
/** A mark that is there or absent, never `false` */
const isFlag = (value: unknown): value is true | undefined => value === undefined || value === true;

export function parsePoints(value: unknown, min: number): CellPoint[] | null {
  if (!Array.isArray(value) || value.length < min || value.length > DRAWING_LIMITS.points) return null;
  const points: CellPoint[] = [];
  for (const entry of value) {
    const raw = objectWith(entry, ['x', 'y']);
    const x = place(raw?.x);
    const y = place(raw?.y);
    if (x === null || y === null) return null;
    points.push({ x, y });
  }
  return points;
}

function parseCorners(value: unknown): Corner[] | null {
  if (!Array.isArray(value) || value.length < 3 || value.length > DRAWING_LIMITS.points) return null;
  const corners: Corner[] = [];
  for (const entry of value) {
    const raw = objectWith(entry, ['x', 'y', 'bend']);
    const [x, y, bend] = [place(raw?.x), place(raw?.y), raw?.bend === undefined ? 0 : number(raw.bend, -1, 1)];
    if (x === null || y === null || bend === null) return null;
    corners.push({ x, y, ...(bend === 0 ? {} : { bend }) });
  }
  return corners;
}

function parseOutline(value: unknown): Outline | null {
  const raw = objectWith(value, ['shape', 'corners', 'x', 'y', 'width', 'height', 'turn']);
  if (raw?.shape === 'corners') {
    const own = objectWith(value, ['shape', 'corners']);
    const corners = own && parseCorners(own.corners);
    return corners && { shape: 'corners', corners };
  }
  if (raw?.shape !== 'oval' || 'corners' in raw) return null;
  const [x, y, width, height, turn] = [place(raw.x), place(raw.y), length(raw.width), length(raw.height), angle(raw.turn)];
  return x === null || y === null || width === null || height === null || turn === null ? null : { shape: 'oval', x, y, width, height, turn };
}

function parseOpenings(value: unknown, walls: number): RoomOpening[] | null {
  if (!Array.isArray(value) || value.length > DRAWING_LIMITS.openings) return null;
  const openings: RoomOpening[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    const raw = objectWith(entry, ['id', 'kind', 'wall', 'at', 'width', 'secret']);
    if (!raw || !isOneOf(OPENING_KINDS, raw.kind) || !isInt(raw.wall, 0, walls - 1) || !isFlag(raw.secret)) return null;
    const at = number(raw.at, 0, 1);
    const width = length(raw.width);
    if (at === null || width === null || !isUuid(raw.id)) return null;
    const id = raw.id.toLowerCase();
    if (seen.has(id)) return null;
    seen.add(id);
    openings.push({ id, kind: raw.kind, wall: raw.wall, at, width, ...(raw.secret ? { secret: true as const } : {}) });
  }
  return openings;
}

const BASE = ['id', 'kind', 'order', 'secret', 'group', 'locked', 'ai'] as const;

function parseBase(raw: Partial<Record<(typeof BASE)[number], unknown>>): PartBase | null {
  if (!isUuid(raw.id) || !isInt(raw.order, -DRAWING_LIMITS.order, DRAWING_LIMITS.order) || !isFlag(raw.secret) || !isFlag(raw.locked)) return null;
  if ((raw.group !== undefined && !isUuid(raw.group)) || (raw.ai !== undefined && !isAiStage(raw.ai))) return null;
  return {
    id: raw.id.toLowerCase(),
    order: raw.order,
    ...(raw.secret ? { secret: true as const } : {}),
    ...(raw.group === undefined ? {} : { group: raw.group.toLowerCase() }),
    ...(raw.locked ? { locked: true as const } : {}),
    ...(raw.ai === undefined ? {} : { ai: raw.ai }),
  };
}

/** Missing means none; an empty list is written by nobody */
function parseCuts(value: unknown): { cuts?: Cut[] } | null {
  if (value === undefined) return {};
  if (!Array.isArray(value) || value.length < 1 || value.length > DRAWING_LIMITS.cuts) return null;
  const cuts: Cut[] = [];
  let count = 0;
  for (const entry of value) {
    const raw = objectWith(entry, ['points', 'width', 'soft']);
    const points = parsePoints(raw?.points, 1);
    const width = length(raw?.width);
    if (!points || width === null || !isPercent(raw?.soft)) return null;
    count += points.length;
    cuts.push({ points, width, soft: raw.soft });
  }
  return count > DRAWING_LIMITS.cutPoints ? null : { cuts };
}

function parseStroke(value: unknown): StrokePart | null {
  const raw = objectWith(value, [...BASE, 'material', 'points', 'width', 'opacity', 'soft', 'cuts']);
  const base = raw && parseBase(raw);
  if (!base || !isAsset(raw.material) || !isPercent(raw.opacity) || !isPercent(raw.soft)) return null;
  // One point is a dab of the brush
  const points = parsePoints(raw.points, 1);
  const width = length(raw.width);
  const cuts = parseCuts(raw.cuts);
  return points && width !== null && cuts ? { ...base, kind: 'stroke', material: raw.material, points, width, opacity: raw.opacity, soft: raw.soft, ...cuts } : null;
}

function parseArea(value: unknown): AreaPart | null {
  const raw = objectWith(value, [...BASE, 'material', 'outline', 'soft', 'cuts']);
  const base = raw && parseBase(raw);
  if (!base || !isAsset(raw.material) || !isPercent(raw.soft)) return null;
  const outline = parseOutline(raw.outline);
  const cuts = parseCuts(raw.cuts);
  return outline && cuts && { ...base, kind: 'area', material: raw.material, outline, soft: raw.soft, ...cuts };
}

function parseLine(value: unknown): LinePart | null {
  const raw = objectWith(value, [...BASE, 'line', 'material', 'points', 'width']);
  const base = raw && parseBase(raw);
  if (!base || !isOneOf(LINE_KINDS, raw.line) || !isAsset(raw.material)) return null;
  const points = parsePoints(raw.points, 2);
  const width = length(raw.width);
  return points && width !== null ? { ...base, kind: 'line', line: raw.line, material: raw.material, points, width } : null;
}

function parseRoom(value: unknown): RoomPart | null {
  const raw = objectWith(value, [...BASE, 'name', 'outline', 'wall', 'floor', 'decay', 'openings']);
  const base = raw && parseBase(raw);
  if (!base || !isText(raw.name, DRAWING_LIMITS.name, 0) || !isAsset(raw.wall) || !isAsset(raw.floor) || !isPercent(raw.decay)) return null;
  const outline = parseOutline(raw.outline);
  const openings = outline && parseOpenings(raw.openings, wallCount(outline));
  return openings && { ...base, kind: 'room', name: raw.name.trim(), outline, wall: raw.wall, floor: raw.floor, decay: raw.decay, openings };
}

/** Missing means none, as with cuts */
function parseShownIn(value: unknown): { shownIn?: string[] } | null {
  if (value === undefined) return {};
  if (!Array.isArray(value) || value.length < 1 || value.length > DRAWING_LIMITS.shownIn || !value.every(isUuid) || new Set(value).size !== value.length) return null;
  return { shownIn: value.map((id) => id.toLowerCase()) };
}

function parseObject(value: unknown): ObjectPart | null {
  const raw = objectWith(value, [...BASE, 'asset', 'x', 'y', 'width', 'height', 'turn', 'mirrored', 'shownIn']);
  const base = raw && parseBase(raw);
  const shownIn = parseShownIn(raw?.shownIn);
  if (!base || !shownIn || !isAsset(raw.asset) || !isFlag(raw.mirrored)) return null;
  const [x, y, width, height, turn] = [place(raw.x), place(raw.y), length(raw.width), length(raw.height), angle(raw.turn)];
  if (x === null || y === null || width === null || height === null || turn === null) return null;
  return { ...base, kind: 'object', asset: raw.asset, x, y, width, height, turn, ...(raw.mirrored ? { mirrored: true as const } : {}), ...shownIn };
}

function parseLabel(value: unknown): LabelPart | null {
  const raw = objectWith(value, [...BASE, 'text', 'x', 'y', 'size', 'turn', 'shownIn']);
  const base = raw && parseBase(raw);
  const shownIn = parseShownIn(raw?.shownIn);
  if (!base || !shownIn || !isText(raw.text, DRAWING_LIMITS.text)) return null;
  const [x, y, size, turn] = [place(raw.x), place(raw.y), length(raw.size), angle(raw.turn)];
  return x === null || y === null || size === null || turn === null ? null : { ...base, kind: 'label', text: raw.text.trim(), x, y, size, turn, ...shownIn };
}

function parsePlace(value: unknown): PlacePart | null {
  const raw = objectWith(value, [...BASE, 'nodeId', 'x', 'y', 'shownIn']);
  const base = raw && parseBase(raw);
  const shownIn = parseShownIn(raw?.shownIn);
  if (!base || !shownIn || base.secret || !isUuid(raw.nodeId)) return null;
  const { secret: _never, ...rest } = base;
  const [x, y] = [place(raw.x), place(raw.y)];
  return x === null || y === null ? null : { ...rest, kind: 'place', nodeId: raw.nodeId.toLowerCase(), x, y, ...shownIn };
}

const PARSERS = { stroke: parseStroke, area: parseArea, line: parseLine, room: parseRoom, object: parseObject, label: parseLabel, place: parsePlace } as const satisfies Record<DrawingPart['kind'], (value: unknown) => DrawingPart | null>;
const KINDS = ['stroke', 'area', 'line', 'room', 'object', 'label', 'place'] as const satisfies readonly DrawingPart['kind'][];

export function parsePart(value: unknown): DrawingPart | null {
  if (typeof value !== 'object' || value === null || !('kind' in value) || !isOneOf(KINDS, value.kind)) return null;
  return PARSERS[value.kind](value);
}

/** Strokes and areas are one ground, painted over each other; the rest lies on it in this order */
const LEVEL: Record<DrawingPart['kind'], number> = { stroke: 0, area: 0, line: 1, room: 2, object: 3, label: 4, place: 5 };

/** From the bottom to the top; the same on every device */
export const inDrawingOrder = <T extends DrawingPart>(parts: readonly T[]): T[] =>
  [...parts].sort((a, b) => LEVEL[a.kind] - LEVEL[b.kind] || a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
