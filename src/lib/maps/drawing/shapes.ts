/**
 * Geometry of the drawing tools (plan 20261224_plan_map_drawing.md, step 6):
 * what a hand, a pen or the keys draw becomes the numbers of a part. Pure;
 * lengths are cells.
 */
import { textWidth } from './letters';
import { waterOf } from './materials';
import { placesOf } from './places';
import { awayFrom, depthOf, outlinePoints, wallCount, wallSpot, type CellPoint, type Outline } from './outline';
import { inDrawingOrder, type AreaPart, type DrawingPart, type LabelPart, type LinePart, type ObjectPart, type RoomOpening, type RoomPart } from './parts';

/** How thick the walls of rooms are */
export const WALL_WIDTH = 0.32;
/** Smaller shapes are a slip of the hand */
const SHAPE_MIN = 0.5;

export interface Bounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export const snapped = ({ x, y }: CellPoint, step: number): CellPoint => ({ x: Math.round(x / step) * step, y: Math.round(y / step) * step });

/** The rectangle between two corners, clockwise from its upper left one */
export function rectangle(a: CellPoint, b: CellPoint): Outline | null {
  const [left, right, top, bottom] = [Math.min(a.x, b.x), Math.max(a.x, b.x), Math.min(a.y, b.y), Math.max(a.y, b.y)];
  if (right - left < SHAPE_MIN || bottom - top < SHAPE_MIN) return null;
  return {
    shape: 'corners',
    corners: [
      { x: left, y: top },
      { x: right, y: top },
      { x: right, y: bottom },
      { x: left, y: bottom },
    ],
  };
}

/** The oval in the box between two corners. A circle starts at `a` and is as large as the longer side. */
export function oval(a: CellPoint, b: CellPoint, circle: boolean): Outline | null {
  let [dx, dy] = [b.x - a.x, b.y - a.y];
  if (circle) {
    const size = Math.max(Math.abs(dx), Math.abs(dy));
    [dx, dy] = [dx < 0 ? -size : size, dy < 0 ? -size : size];
  }
  const [width, height] = [Math.abs(dx), Math.abs(dy)];
  return width < SHAPE_MIN || height < SHAPE_MIN ? null : { shape: 'oval', x: a.x + dx / 2, y: a.y + dy / 2, width, height, turn: 0 };
}

/** Twice the area, below zero against the clock */
const twiceOf = (corners: readonly CellPoint[]): number =>
  corners.reduce((sum, { x, y }, index) => {
    const next = corners[(index + 1) % corners.length];
    return sum + x * next.y - next.x * y;
  }, 0);
const isClockwise = (corners: readonly CellPoint[]): boolean => twiceOf(corners) / 2 >= SHAPE_MIN * SHAPE_MIN;

/** Set corners as an outline, clockwise as everywhere */
export function polygon(points: readonly CellPoint[]): Outline | null {
  const corners = points.filter((point, index) => {
    const before = points[(index + points.length - 1) % points.length];
    return point.x !== before.x || point.y !== before.y;
  });
  const twice = twiceOf(corners);
  if (corners.length < 3 || Math.abs(twice) / 2 < SHAPE_MIN * SHAPE_MIN) return null;
  return { shape: 'corners', corners: twice > 0 ? corners : [...corners].reverse() };
}

/** Leaves out points that lie closer than `reach` to the way without them, and more of them until at most `max` are left */
export function simplified(points: readonly CellPoint[], reach: number, max: number): CellPoint[] {
  if (points.length < 3) return [...points];
  const keep = new Set([0, points.length - 1]);
  const open: [number, number][] = [[0, points.length - 1]];
  for (let span = open.pop(); span; span = open.pop()) {
    const [from, to] = span;
    let [far, at] = [reach, -1];
    for (let index = from + 1; index < to; index += 1) {
      const away = awayFrom(points[index], points[from], points[to]);
      if (away > far) [far, at] = [away, index];
    }
    if (at < 0) continue;
    keep.add(at);
    open.push([from, at], [at, to]);
  }
  return keep.size > max ? simplified(points, reach * 2, max) : points.filter((_, index) => keep.has(index));
}

/** Pieces a bent wall is measured in */
const PIECES = 64;
const piecesOf = (outline: Outline, wall: number): number => (outline.shape === 'corners' && !outline.corners[wall].bend ? 1 : PIECES);

function wallLength(outline: Outline, wall: number): number {
  const count = piecesOf(outline, wall);
  let length = 0;
  for (let piece = 0; piece < count; piece += 1) {
    const [a, b] = [wallSpot(outline, wall, piece / count), wallSpot(outline, wall, (piece + 1) / count)];
    length += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return length;
}

export interface WallHit {
  room: RoomPart;
  wall: number;
  at: number;
}

/** The wall of a room next to a point, at most `reach` away; of two equally near ones the room drawn later */
export function nearestWall(rooms: readonly RoomPart[], point: CellPoint, reach: number): WallHit | null {
  let best: WallHit | null = null;
  let least = reach;
  for (const room of rooms) {
    for (let wall = 0; wall < wallCount(room.outline); wall += 1) {
      const count = piecesOf(room.outline, wall);
      for (let piece = 0; piece < count; piece += 1) {
        const [a, b] = [wallSpot(room.outline, wall, piece / count), wallSpot(room.outline, wall, (piece + 1) / count)];
        const away = awayFrom(point, a, b);
        if (away > least) continue;
        const [dx, dy] = [b.x - a.x, b.y - a.y];
        const part = Math.min(1, Math.max(0, ((point.x - a.x) * dx + (point.y - a.y) * dy) / Math.max(1e-9, dx * dx + dy * dy)));
        [least, best] = [away, { room, wall, at: (piece + part) / count }];
      }
    }
  }
  return best;
}

/**
 * Where a door of this width sits when someone points at a wall: whole within
 * it, and with `step` on the lines of the grid. Null when the wall is too short.
 */
export function openingSpot({ room: { outline }, wall, at }: WallHit, width: number, step: number | null): number | null {
  const length = wallLength(outline, wall);
  if (outline.shape === 'oval') return width > length / 3 ? null : at % 1;
  const rim = (width + WALL_WIDTH) / 2;
  if (length < 2 * rim) return null;
  const along = step === null ? at * length : Math.round((at * length) / step) * step;
  return Math.min(length - rim, Math.max(rim, along)) / length;
}

const inCells = (outline: Outline, opening: Pick<RoomOpening, 'wall' | 'at'>): CellPoint => wallSpot(outline, opening.wall, opening.at);

/** The room with this opening, which takes the place of those it would overlap */
export function withOpening(room: RoomPart, opening: RoomOpening): RoomPart {
  const spot = inCells(room.outline, opening);
  const free = room.openings.filter((other) => {
    if (other.wall !== opening.wall) return true;
    const at = inCells(room.outline, other);
    return Math.hypot(at.x - spot.x, at.y - spot.y) >= (other.width + opening.width) / 2 - 0.01;
  });
  return { ...room, openings: [...free, opening] };
}

/** The part somewhere else */
export function moved<T extends DrawingPart>(part: T, dx: number, dy: number): T {
  const shift = <P extends CellPoint>(point: P): P => ({ ...point, x: point.x + dx, y: point.y + dy });
  const outline = (value: Outline): Outline => (value.shape === 'oval' ? shift(value) : { ...value, corners: value.corners.map(shift) });
  if ('outline' in part) return { ...part, outline: outline(part.outline), ...('cuts' in part && part.cuts ? { cuts: part.cuts.map((cut) => ({ ...cut, points: cut.points.map(shift) })) } : {}) };
  if ('points' in part) return { ...part, points: part.points.map(shift), ...('cuts' in part && part.cuts ? { cuts: part.cuts.map((cut) => ({ ...cut, points: cut.points.map(shift) })) } : {}) };
  return { ...part, x: part.x + dx, y: part.y + dy };
}

/** Water changes this far around: its shore, and the shallows of water that joins it */
const WATER_REACH = 4;
const isWater = (part: DrawingPart): part is AreaPart | LinePart => (part.kind === 'area' || part.kind === 'line') && waterOf(part.material) !== null;

/** Around everything a part paints, without its shadow. For a text as wide as it could be, because its letters may not be there yet. */
export function boundsOf(part: DrawingPart): Bounds {
  const points = 'outline' in part ? outlinePoints(part.outline) : 'points' in part ? part.points : [part];
  const rim = isWater(part) ? WATER_REACH + ('width' in part ? part.width : 0) : part.kind === 'room' ? WALL_WIDTH : part.kind === 'object' ? Math.hypot(part.width, part.height) / 2 : part.kind === 'label' ? (part.size * (part.text.length + 2)) / 2 : 'width' in part ? part.width : 1;
  const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)];
  return { left: Math.min(...xs) - rim, top: Math.min(...ys) - rim, right: Math.max(...xs) + rim, bottom: Math.max(...ys) + rim };
}

/** What stands on the map with a middle and a turn */
export type Thing = ObjectPart | LabelPart;
export const isThing = (part: DrawingPart): part is Thing => part.kind === 'object' || part.kind === 'label';
const sizeOf = (part: Thing): { width: number; height: number } => (part.kind === 'object' ? part : { width: (textWidth(part.text) + 0.2) * part.size, height: 1.2 * part.size });

/** The corners of a thing as it lies, clockwise from its upper left one; `rim` moves them outwards */
export function cornersOf(part: Thing, rim = 0): CellPoint[] {
  const { width, height } = sizeOf(part);
  return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([across, down]) => fromMiddle(part, across * (width / 2 + rim), down * (height / 2 + rim)));
}
/** A point seen from the middle of a thing, which turns with it */
function fromMiddle({ x, y, turn }: Thing, across: number, down: number): CellPoint {
  const angle = (turn * Math.PI) / 180;
  return { x: x + across * Math.cos(angle) - down * Math.sin(angle), y: y + across * Math.sin(angle) + down * Math.cos(angle) };
}
function liesUnder(part: Thing, point: CellPoint, reach: number): boolean {
  const { width, height } = sizeOf(part);
  const angle = (-part.turn * Math.PI) / 180;
  const [dx, dy] = [point.x - part.x, point.y - part.y];
  return Math.abs(dx * Math.cos(angle) - dy * Math.sin(angle)) <= Math.max(reach, width / 2) && Math.abs(dx * Math.sin(angle) + dy * Math.cos(angle)) <= Math.max(reach, height / 2);
}

/** What the places on a drawing are called; null for one the reader can't open */
export interface PlaceNames {
  of: (nodeId: string) => string | null;
  /** Height of the letters in cells */
  size: number;
}
/** From a spot to the lower edge of its name, in heights of its letters (maps.late.css) */
const NAME_REACH = 2;

export interface Picked {
  id: string;
  /** A door or window of the room */
  opening?: string;
}

const distanceTo = (points: readonly CellPoint[], point: CellPoint): number =>
  points.length === 1 ? awayFrom(point, points[0], points[0]) : points.slice(1).reduce((least, next, index) => Math.min(least, awayFrom(point, points[index], next)), Infinity);

/** What lies uppermost under a point. The ground is not picked, except for lakes: strokes lie over each other everywhere. */
export function pickAt(parts: readonly DrawingPart[], point: CellPoint, reach: number, names: PlaceNames | null = null): Picked | null {
  const upper = inDrawingOrder(parts).reverse();
  for (const part of names ? placesOf(parts) : []) {
    const name = names?.of(part.nodeId);
    if (!names || !name) continue;
    const half = Math.max(reach, (textWidth(name) * names.size) / 2);
    // The name stands below its spot
    if (Math.abs(point.x - part.x) <= half && point.y >= part.y - reach && point.y <= part.y + NAME_REACH * names.size) return { id: part.id };
  }
  for (const part of upper) if (isThing(part) && liesUnder(part, point, reach)) return { id: part.id };
  for (const part of upper) {
    if (part.kind !== 'room') continue;
    for (const opening of part.openings) {
      const spot = inCells(part.outline, opening);
      if (Math.hypot(point.x - spot.x, point.y - spot.y) <= Math.max(reach, opening.width / 2)) return { id: part.id, opening: opening.id };
    }
  }
  for (const part of upper) {
    if (part.kind === 'line' && distanceTo(part.points, point) <= Math.max(reach, part.width / 2)) return { id: part.id };
    if ((part.kind === 'room' || (part.kind === 'area' && isWater(part))) && depthOf(part.outline)(point) !== null) return { id: part.id };
  }
  return null;
}

/** Where a picked part is pulled into another shape: one of its corners, or a side or corner of the box around it */
export type Grip = CellPoint & ({ corner: number } | { across: -1 | 0 | 1; down: -1 | 0 | 1 } | { turns: true });
/** Pixels of the page: how far outside an object its corners are pulled, and how far above it is turned */
const OBJECT_GRIPS = { corner: 8, turn: 34 } as const;
/** More corners than this come from drawing by hand; pulling at one of them would say nothing */
const GRIPS_MOST = 40;

const isLevel = (outline: Outline): boolean =>
  outline.shape === 'oval' ? outline.turn === 0 : outline.corners.length === 4 && outline.corners.every(({ x, y, bend }, index) => !bend && (x === outline.corners[(index + 1) % 4].x) !== (y === outline.corners[(index + 1) % 4].y));
const boxOf = (outline: Outline): Bounds => {
  const points = outline.shape === 'oval' ? [{ x: outline.x - outline.width / 2, y: outline.y - outline.height / 2 }, { x: outline.x + outline.width / 2, y: outline.y + outline.height / 2 }] : outlinePoints(outline);
  const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)];
  return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
};

/** `pixel`: how many cells one pixel of the page is */
export function gripsOf(part: DrawingPart, pixel: number): Grip[] {
  if (isThing(part) && !part.locked) {
    const ways = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const;
    return [...cornersOf(part, OBJECT_GRIPS.corner * pixel).map((spot, index) => ({ ...spot, across: ways[index][0], down: ways[index][1] })), { ...fromMiddle(part, 0, -sizeOf(part).height / 2 - OBJECT_GRIPS.turn * pixel), turns: true }];
  }
  if (part.locked || (part.kind !== 'room' && part.kind !== 'area' && part.kind !== 'line')) return [];
  const points = part.kind === 'line' ? part.points : part.outline.shape === 'corners' ? part.outline.corners : [];
  if (part.kind === 'line' || (!isLevel(part.outline) && points.length > 0 && points.length <= GRIPS_MOST)) return points.length > GRIPS_MOST ? [] : points.map(({ x, y }, corner) => ({ x, y, corner }));
  // An oval that is turned has no level box to pull at
  if (part.outline.shape === 'oval' && part.outline.turn !== 0) return [];
  const { left, top, right, bottom } = boxOf(part.outline);
  const steps = [-1, 0, 1] as const;
  return steps.flatMap((down) => steps.filter((across) => across !== 0 || down !== 0).map((across) => ({ x: left + ((across + 1) / 2) * (right - left), y: top + ((down + 1) / 2) * (bottom - top), across, down })));
}

/** Doors stay at their share of the wall, moved off its ends; those it has become too short for are gone */
export const refitted = (room: RoomPart): RoomPart => ({
  ...room,
  openings: room.openings.flatMap((opening) => {
    const at = openingSpot({ room, wall: opening.wall, at: opening.at }, opening.width, null);
    return at === null ? [] : [{ ...opening, at }];
  }),
});

/** Between 0 and 360 degrees */
export const fullTurn = (turn: number): number => ((turn % 360) + 360) % 360;
/** So near to an eighth of a circle a hand means it */
const NEAR_EIGHTH = 4;

/** A thing pulled larger at a corner, or turned; it stays where its middle is */
function pulled(part: Thing, grip: Grip, to: CellPoint, step: number | null): Thing | null {
  if ('turns' in grip) {
    const turn = (Math.atan2(to.y - part.y, to.x - part.x) * 180) / Math.PI + 90;
    const eighth = Math.round(turn / 45) * 45;
    return { ...part, turn: fullTurn(step !== null ? Math.round(turn / step) * step : Math.abs(turn - eighth) <= NEAR_EIGHTH ? eighth : Math.round(turn)) };
  }
  const scale = Math.hypot(to.x - part.x, to.y - part.y) / Math.max(1e-6, Math.hypot(grip.x - part.x, grip.y - part.y));
  return part.kind === 'object' ? sized(part, part.width * scale) : part.size * scale < OBJECT_SIDE.least || part.size * scale > OBJECT_SIDE.most ? null : { ...part, size: part.size * scale };
}
/** Smallest and longest side of an object, in cells */
const OBJECT_SIDE = { least: 0.1, most: 60 } as const;
/** The object as wide as this, with the same proportions; null when it would be a dot or cover the map */
export function sized(part: ObjectPart, width: number): ObjectPart | null {
  const height = (part.height * width) / part.width;
  return Math.max(width, height) < OBJECT_SIDE.least || Math.max(width, height) > OBJECT_SIDE.most ? null : { ...part, width, height };
}

/** The part with one grip pulled to a point; null when nothing sensible would be left. `step`: degrees an object is turned by, null for freely */
export function reshaped(part: DrawingPart, grip: Grip, to: CellPoint, step: number | null = null): DrawingPart | null {
  if (isThing(part)) return pulled(part, grip, to, step);
  if ('turns' in grip) return null;
  if (part.kind === 'line') {
    if (!('corner' in grip)) return null;
    const points = part.points.map((point, index) => (index === grip.corner ? { x: to.x, y: to.y } : point));
    const beside = [points[grip.corner - 1], points[grip.corner + 1]];
    return beside.some((point) => point && point.x === to.x && point.y === to.y) ? null : { ...part, points };
  }
  if (part.kind !== 'room' && part.kind !== 'area') return null;
  let outline: Outline;
  if ('corner' in grip) {
    if (part.outline.shape === 'oval') return null;
    const corners = part.outline.corners.map((corner, index) => (index === grip.corner ? { ...corner, x: to.x, y: to.y } : corner));
    // Turned inside out, the walls would count the other way round and doors change places
    if (!isClockwise(corners)) return null;
    outline = { ...part.outline, corners };
  } else {
    const old = boxOf(part.outline);
    const round = part.outline.shape === 'oval' && part.outline.width === part.outline.height && grip.across !== 0 && grip.down !== 0;
    let [width, height] = [grip.across === 0 ? old.right - old.left : grip.across * (to.x - (grip.across > 0 ? old.left : old.right)), grip.down === 0 ? old.bottom - old.top : grip.down * (to.y - (grip.down > 0 ? old.top : old.bottom))];
    if (round) width = height = Math.max(width, height);
    if (width < SHAPE_MIN || height < SHAPE_MIN) return null;
    const [left, top] = [grip.across < 0 ? old.right - width : old.left, grip.down < 0 ? old.bottom - height : old.top];
    if (part.outline.shape === 'oval') outline = { ...part.outline, x: left + width / 2, y: top + height / 2, width, height };
    else {
      const [across, down] = [width / (old.right - old.left), height / (old.bottom - old.top)];
      outline = { ...part.outline, corners: part.outline.corners.map((corner) => ({ ...corner, x: left + (corner.x - old.left) * across, y: top + (corner.y - old.top) * down })) };
    }
  }
  return part.kind === 'room' ? refitted({ ...part, outline }) : { ...part, outline };
}
