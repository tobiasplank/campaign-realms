/**
 * What the finished picture of a drawing may show (plan
 * 20261224_plan_map_drawing.md, section 4). Players receive that picture, so
 * this is the only way from a drawing to it: nothing secret passes, and
 * nothing that stands in secret rooms. Where that can be read two ways, the
 * editor names the parts before "Done": `reachingIntoSecret`,
 * `doorsIntoSecret` and `hiddenWithSecret`.
 */
import { depthOf, outlinePoints, wallSpot, type CellPoint, type Outline } from './outline';
import { inDrawingOrder, type DrawingPart, type PlacePart, type RoomOpening, type RoomPart } from './parts';

/** Everything that is painted; places are marks of the map and go through `saveMarks` */
export type PicturePart = Exclude<DrawingPart, PlacePart>;

/** Neighbours share a wall, and a path may end in it: only what goes further in counts */
const WALL = 0.25;
const SPACING = 0.5;
/** What a brush paints this far past a wall still belongs to the room */
const SPILL = 0.5;
/** Beside a wall, in cells and as a share of the room: far enough that `depthOf` doesn't take it for the wall */
const BESIDE = { least: 0.05, share: 0.005 } as const;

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
const closed = (outline: Outline): CellPoint[] => {
  const points = outlinePoints(outline);
  return [...points, points[0]];
};

interface Rooms {
  /** How deep a point lies in one of them: 0 on a wall, null outside of all */
  depth: (point: CellPoint) => number | null;
  /** Spots close to both sides of every wall */
  besideWalls: readonly CellPoint[];
}

function roomsOf(rooms: readonly RoomPart[]): Rooms {
  const depths = rooms.map((room) => depthOf(room.outline));
  return {
    depth: (point) =>
      depths.reduce<number | null>((deepest, depth) => {
        const here = depth(point);
        return here === null ? deepest : Math.max(deepest ?? 0, here);
      }, null),
    besideWalls: rooms.flatMap(({ outline }) => {
      const way = closed(outline);
      const [xs, ys] = [way.map(({ x }) => x), way.map(({ y }) => y)];
      const away = Math.max(BESIDE.least, BESIDE.share * Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)));
      return way.slice(1).flatMap((to, index) => {
        const from = way[index];
        const length = Math.hypot(to.x - from.x, to.y - from.y);
        if (length === 0) return [];
        const [across, down] = [((to.y - from.y) / length) * away, ((from.x - to.x) / length) * away];
        // The corners themselves say nothing about either side
        const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
        return [middle, ...[...along([from, to])].slice(1, -1)].flatMap(({ x, y }) => [
          { x: x + across, y: y + down },
          { x: x - across, y: y - down },
        ]);
      });
    }),
  };
}

const isRoom = (part: DrawingPart): part is RoomPart => part.kind === 'room';
const secretRoomsOf = (parts: readonly DrawingPart[]): Rooms => roomsOf(parts.filter(isRoom).filter((room) => room.secret));
/** The open rooms, only to tell whose wall something hangs on */
const openRoomsOf = (parts: readonly DrawingPart[]): Rooms => roomsOf(parts.filter(isRoom).filter((room) => !room.secret));

/** Spots at the sides of a stroke or line, `reach` away from its middle */
const sides = (way: readonly CellPoint[], reach: number): CellPoint[] =>
  reach <= 0 ? [] : [...along(way)].flatMap(({ x, y }) => Array.from({ length: 8 }, (_, turn) => ({ x: x + reach * Math.cos((turn * Math.PI) / 4), y: y + reach * Math.sin((turn * Math.PI) / 4) })));

/**
 * Whether a part lies in secret rooms as a whole, not necessarily in the same
 * one: a path through two of them side by side does. Its way between the
 * points counts, the inside of an outline too, so a hall between two secret
 * rooms, a castle with secret towers and a yard inside secret wings are not
 * hidden with them. Objects and labels count by their middle.
 */
function liesIn(part: PicturePart, secret: Rooms, open: Rooms): boolean {
  const covered = (point: CellPoint) => secret.depth(point) !== null;
  if ('outline' in part) {
    if (![...along(closed(part.outline))].every(covered)) return false;
    // With all of its edge covered, a gap inside has secret walls around it
    const inside = depthOf(part.outline);
    return secret.besideWalls.every((point) => covered(point) || !inside(point));
  }
  const way = 'points' in part ? [...along(part.points)] : [part];
  if (!way.every(covered)) return false;
  // What only hangs on the wall belongs to an open room on its other side
  if (way.every((point) => secret.depth(point) === 0 && open.depth(point) !== null)) return false;
  return !('points' in part) || sides(part.points, part.width / 2 - SPILL).every(covered);
}

/** The parts of the players' picture, from the bottom to the top. A part that reaches out of secret rooms is shown as a whole. */
export function pictureParts(parts: readonly DrawingPart[]): PicturePart[] {
  const [secret, open] = [secretRoomsOf(parts), openRoomsOf(parts)];
  const shown = parts.flatMap((part): PicturePart[] => {
    if (part.kind === 'place' || part.secret || liesIn(part, secret, open)) return [];
    return [part.kind === 'room' ? { ...part, openings: part.openings.filter((opening) => !opening.secret) } : part];
  });
  return inDrawingOrder(shown);
}

function cornersOf(part: Extract<PicturePart, { kind: 'object' }>): CellPoint[] {
  const turn = (part.turn * Math.PI) / 180;
  const corner = (across: number, down: number): CellPoint => {
    const [x, y] = [(across * part.width) / 2, (down * part.height) / 2];
    return { x: part.x + x * Math.cos(turn) - y * Math.sin(turn), y: part.y + x * Math.sin(turn) + y * Math.cos(turn) };
  };
  return [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1), corner(-1, -1)];
}

/** What of a part players could notice inside a secret room: its edge, its way and what was rubbed out of it */
function waysOf(part: PicturePart): CellPoint[][] {
  if (part.kind === 'object') return [cornersOf(part)];
  const cuts = 'cuts' in part ? (part.cuts ?? []).map((cut) => cut.points) : [];
  return ['outline' in part ? closed(part.outline) : 'points' in part ? part.points : [part], ...cuts];
}

/**
 * Parts players see although they reach into a secret room, so they could
 * tell that something is there.
 */
export function reachingIntoSecret(parts: readonly DrawingPart[]): PicturePart[] {
  const secret = secretRoomsOf(parts);
  const deep = (point: CellPoint) => (secret.depth(point) ?? 0) > WALL;
  return pictureParts(parts).filter((part) => waysOf(part).some((way) => [...along(way)].some(deep)));
}

/** Doors and windows players see in a wall that a secret room stands behind */
export function doorsIntoSecret(parts: readonly DrawingPart[]): { room: RoomPart; opening: RoomOpening }[] {
  const secret = secretRoomsOf(parts);
  return pictureParts(parts)
    .filter(isRoom)
    .flatMap((room) => room.openings.filter((opening) => secret.depth(wallSpot(room.outline, opening.wall, opening.at)) !== null).map((opening) => ({ room, opening })));
}

/**
 * Parts nobody marked as secret that players don't see because they lie in
 * secret rooms, and that touch or pass a wall: they may have been meant for
 * the other side.
 */
export function hiddenWithSecret(parts: readonly DrawingPart[]): PicturePart[] {
  const [secret, open] = [secretRoomsOf(parts), openRoomsOf(parts)];
  const within = (point: CellPoint) => (secret.depth(point) ?? 0) > 0;
  return parts.flatMap((part): PicturePart[] => {
    if (part.kind === 'place' || part.secret || !liesIn(part, secret, open)) return [];
    const edge = part.kind === 'object' ? cornersOf(part) : 'outline' in part ? closed(part.outline) : 'points' in part ? [...along(part.points), ...sides(part.points, part.width / 2)] : [part];
    return edge.every(within) ? [] : [part];
  });
}
