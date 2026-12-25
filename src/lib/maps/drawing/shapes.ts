/**
 * Geometry of the drawing tools (plan 20261224_plan_map_drawing.md, step 6):
 * what a hand, a pen or the keys draw becomes the numbers of a part. Pure;
 * lengths are cells.
 */
import { awayFrom, depthOf, outlinePoints, wallCount, wallSpot, type CellPoint, type Outline } from './outline';
import { inDrawingOrder, type DrawingPart, type RoomOpening, type RoomPart } from './parts';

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

/** Set corners as an outline, clockwise as everywhere */
export function polygon(points: readonly CellPoint[]): Outline | null {
  const corners = points.filter((point, index) => {
    const before = points[(index + points.length - 1) % points.length];
    return point.x !== before.x || point.y !== before.y;
  });
  const twice = corners.reduce((sum, { x, y }, index) => {
    const next = corners[(index + 1) % corners.length];
    return sum + x * next.y - next.x * y;
  }, 0);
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

/** Around everything a part paints, without its shadow */
export function boundsOf(part: DrawingPart): Bounds {
  const points = 'outline' in part ? outlinePoints(part.outline) : 'points' in part ? part.points : [part];
  const rim = part.kind === 'room' ? WALL_WIDTH : part.kind === 'object' ? Math.hypot(part.width, part.height) / 2 : part.kind === 'label' ? part.size * part.text.length : 'width' in part ? part.width : 1;
  const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)];
  return { left: Math.min(...xs) - rim, top: Math.min(...ys) - rim, right: Math.max(...xs) + rim, bottom: Math.max(...ys) + rim };
}

export interface Picked {
  id: string;
  /** A door or window of the room */
  opening?: string;
}

const distanceTo = (points: readonly CellPoint[], point: CellPoint): number =>
  points.length === 1 ? awayFrom(point, points[0], points[0]) : points.slice(1).reduce((least, next, index) => Math.min(least, awayFrom(point, points[index], next)), Infinity);

/** What lies uppermost under a point. The ground is not picked: strokes lie over each other everywhere. */
export function pickAt(parts: readonly DrawingPart[], point: CellPoint, reach: number): Picked | null {
  const upper = inDrawingOrder(parts).reverse();
  for (const part of upper) {
    if (part.kind !== 'room') continue;
    for (const opening of part.openings) {
      const spot = inCells(part.outline, opening);
      if (Math.hypot(point.x - spot.x, point.y - spot.y) <= Math.max(reach, opening.width / 2)) return { id: part.id, opening: opening.id };
    }
  }
  for (const part of upper) {
    if (part.kind === 'line' && distanceTo(part.points, point) <= Math.max(reach, part.width / 2)) return { id: part.id };
    if (part.kind === 'room' && depthOf(part.outline)(point) !== null) return { id: part.id };
  }
  return null;
}
