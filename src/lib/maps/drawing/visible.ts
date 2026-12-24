/**
 * What the finished picture of a drawing may show (plan
 * 20261224_plan_map_drawing.md, section 4). Players receive that picture, so
 * this is the only way from a drawing to it: nothing secret passes, and
 * nothing that stands in secret rooms.
 */
import { depthOf, insideOf, outlinePoints, type CellPoint } from './outline';
import { inDrawingOrder, type DrawingPart, type PlacePart } from './parts';

/** Everything that is painted; places are marks of the map and go through `saveMarks` */
export type PicturePart = Exclude<DrawingPart, PlacePart>;

/** Objects and labels count by their middle, everything else when all of its points lie in the room */
function pointsOf(part: PicturePart): readonly CellPoint[] {
  if ('points' in part) return part.points;
  return 'outline' in part ? outlinePoints(part.outline) : [part];
}

/**
 * The parts of the players' picture, from the bottom to the top. Every point
 * of a hidden part lies in some secret room, not all in the same one: a path
 * through two secret rooms side by side is hidden. A part that reaches out of
 * them is shown as a whole; `reachingIntoSecret` names those.
 */
export function pictureParts(parts: readonly DrawingPart[]): PicturePart[] {
  const secretRooms = secretRoomsOf(parts).map((room) => insideOf(room.outline));
  const inSecret = (point: CellPoint) => secretRooms.some((inside) => inside(point));
  const shown = parts.flatMap((part): PicturePart[] => {
    if (part.kind === 'place' || part.secret || pointsOf(part).every(inSecret)) return [];
    return [part.kind === 'room' ? { ...part, openings: part.openings.filter((opening) => !opening.secret) } : part];
  });
  return inDrawingOrder(shown);
}

const secretRoomsOf = (parts: readonly DrawingPart[]) => parts.flatMap((part) => (part.kind === 'room' && part.secret ? [part] : []));

/** Neighbours share a wall, and a path may end in it: only what goes further in counts */
const WALL = 0.25;
const SPACING = 0.5;

/** Spots along a way, close enough that no room between two of its points is missed */
function* along(points: readonly CellPoint[]): Generator<CellPoint> {
  yield points[0];
  for (const [index, to] of points.entries()) {
    if (index === 0) continue;
    const from = points[index - 1];
    const count = Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / SPACING);
    for (let step = 1; step <= count; step++) yield { x: from.x + ((to.x - from.x) * step) / count, y: from.y + ((to.y - from.y) * step) / count };
  }
}

/** What of a part players could notice inside a secret room: its edge, its way and what was rubbed out of it */
function waysOf(part: PicturePart): CellPoint[][] {
  if (part.kind === 'object') {
    const turn = (part.turn * Math.PI) / 180;
    const corner = (across: number, down: number): CellPoint => {
      const [x, y] = [(across * part.width) / 2, (down * part.height) / 2];
      return { x: part.x + x * Math.cos(turn) - y * Math.sin(turn), y: part.y + x * Math.sin(turn) + y * Math.cos(turn) };
    };
    return [[corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1), corner(-1, -1)]];
  }
  const points = pointsOf(part);
  const cuts = 'cuts' in part ? (part.cuts ?? []).map((cut) => cut.points) : [];
  return ['outline' in part ? [...points, points[0]] : [...points], ...cuts];
}

/**
 * Parts players see although they reach into a secret room, so they could
 * tell that something is there. The editor names them before "Done".
 */
export function reachingIntoSecret(parts: readonly DrawingPart[]): PicturePart[] {
  const depths = secretRoomsOf(parts).map((room) => depthOf(room.outline));
  if (depths.length === 0) return [];
  const deep = (point: CellPoint) => depths.some((depth) => (depth(point) ?? 0) > WALL);
  return pictureParts(parts).filter((part) => waysOf(part).some((way) => [...along(way)].some(deep)));
}
