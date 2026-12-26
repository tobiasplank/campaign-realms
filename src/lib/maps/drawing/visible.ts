/**
 * What the finished picture of a drawing may show (plan
 * 20261224_plan_map_drawing.md, section 4). Players receive that picture, so
 * this is the only way from a drawing to it: nothing secret passes, and
 * nothing that stands in secret rooms. Places, objects and texts are left out
 * even when they only reach into one, until a DM shows them on purpose
 * (`heldBack`). Where a part can be read two ways, the editor names it before
 * "Done": `reachingIntoSecret`, `doorsIntoSecret` and `hiddenWithSecret`.
 */
import { awayFrom, depthOf, outlinePoints, wallSpot, type CellPoint, type Outline } from './outline';
import { inDrawingOrder, type DrawingPart, type PlacePart, type RoomOpening, type RoomPart } from './parts';
import { placesOf } from './places';
import { cornersOf, isThing, type Thing } from './shapes';

/** Everything that is painted; places are marks of the map and go through `saveMarks` */
export type PicturePart = Exclude<DrawingPart, PlacePart>;

/** Neighbours share a wall, and a path may end in it: only what goes this far in counts, in a narrow passage a share of its width */
const WALL = { most: 0.25, share: 0.25, least: 0.05 } as const;
const SPACING = 0.5;
/** What is painted this far past a wall still belongs to the room */
const SPILL = 0.5;
/** The same for an outline; its corners are further from the room than its sides */
const RIM = SPILL * Math.SQRT2 + 0.001;
/** An open floor up to this much larger than a secret room draws its shape for players: it is named */
const FRAME = 1;
/** Rows and columns of spots that stand for the inside of an outline, and how many lie across a passage */
const SPOTS = { least: 24, most: 96, across: 4 } as const;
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

/** Width of a passage, about half of it for a square: how much room there is for each piece of wall */
function widthOf(way: readonly CellPoint[]): number {
  let [area, length] = [0, 0];
  for (const [index, to] of way.entries()) {
    if (index === 0) continue;
    const from = way[index - 1];
    area += (from.x * to.y - to.x * from.y) / 2;
    length += Math.hypot(to.x - from.x, to.y - from.y);
  }
  return length === 0 ? 0 : (2 * Math.abs(area)) / length;
}

const beside = (point: CellPoint, way: readonly CellPoint[], reach: number): boolean => way.slice(1).some((to, index) => awayFrom(point, way[index], to) <= reach);

interface Rooms {
  /** How deep a point lies in one of them: 0 on a wall, null outside of all */
  depth: (point: CellPoint) => number | null;
  /** Whether a point lies in one of them and not only in its wall */
  deep: (point: CellPoint) => boolean;
  /** Whether a point lies in one of them or at most `reach` beside it */
  near: (point: CellPoint, reach: number) => boolean;
  /** Whether an outline holds one of them as a whole */
  heldBy: (outline: Outline) => boolean;
  /** Spots close to both sides of every wall */
  besideWalls: readonly CellPoint[];
}

function roomsOf(rooms: readonly RoomPart[]): Rooms {
  const depths = rooms.map((room) => depthOf(room.outline));
  const ways = rooms.map((room) => closed(room.outline));
  const walls = ways.map((way) => Math.max(WALL.least, Math.min(WALL.most, WALL.share * widthOf(way))));
  return {
    deep: (point) => depths.some((depth, index) => (depth(point) ?? 0) >= walls[index]),
    near: (point, reach) => depths.some((depth) => depth(point) !== null) || ways.some((way) => beside(point, way, reach)),
    heldBy: (outline) => {
      const [inside, edge] = [depthOf(outline), closed(outline)];
      // One side may lie a little inside the room
      return ways.some((way, index) => [...along(way)].every((point) => inside(point) !== null || beside(point, edge, walls[index])));
    },
    depth: (point) =>
      depths.reduce<number | null>((deepest, depth) => {
        const here = depth(point);
        return here === null ? deepest : Math.max(deepest ?? 0, here);
      }, null),
    besideWalls: ways.flatMap((way) => {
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

/** Whether at least half of the inside of an outline is covered */
function mostly(outline: Outline, covered: (point: CellPoint) => boolean): boolean {
  const points = outlinePoints(outline);
  const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)];
  const [left, top] = [Math.min(...xs), Math.min(...ys)];
  const [width, height] = [Math.max(...xs) - left, Math.max(...ys) - top];
  // A passage around a corner fills little of its frame
  const narrow = widthOf(closed(outline));
  const count = Math.round(Math.min(SPOTS.most, Math.max(SPOTS.least, narrow > 0 ? (SPOTS.across * Math.max(width, height)) / narrow : 0)));
  const [across, down] = [width / count, height / count];
  const inside = depthOf(outline);
  const spots = Array.from({ length: count * count }, (_, index) => ({ x: left + ((index % count) + 0.5) * across, y: top + (Math.floor(index / count) + 0.5) * down })).filter((spot) => inside(spot) !== null);
  return 2 * spots.filter(covered).length >= spots.length;
}

/**
 * Whether an area or a room lies in secret rooms, or is one of them drawn a
 * little too large: its rim would show players where the secret room is.
 */
function outlineLiesIn(outline: Outline, secret: Rooms): boolean {
  const covered = (point: CellPoint) => secret.depth(point) !== null;
  const edge = [...along(closed(outline))];
  if (!edge.every((point) => secret.near(point, RIM))) return false;
  const inside = depthOf(outline);
  // With all of its edge covered, a gap inside has secret walls around it
  if (edge.every(covered) && secret.besideWalls.every((point) => covered(point) || !inside(point))) return true;
  // What isn't covered may only be the rim, and what stands beside a secret room is no rim of it
  return secret.besideWalls.every((point) => covered(point) || (inside(point) ?? 0) <= RIM) && mostly(outline, covered);
}

/**
 * Whether a part lies in secret rooms as a whole, not necessarily in the same
 * one: a path through two of them side by side does. Its way between the
 * points counts, the inside of an outline too, so a hall between two secret
 * rooms, a castle with secret towers and a yard inside secret wings are not
 * hidden with them.
 */
function liesIn(part: Exclude<PicturePart, Thing>, secret: Rooms, open: Rooms): boolean {
  const covered = (point: CellPoint) => secret.depth(point) !== null;
  if ('outline' in part) return outlineLiesIn(part.outline, secret);
  const way = [...along(part.points)];
  if (!way.every(covered)) return false;
  // What only hangs on the wall belongs to an open room on its other side
  if (way.every((point) => secret.depth(point) === 0 && open.depth(point) !== null)) return false;
  return sides(part.points, part.width / 2 - SPILL).every(covered);
}

/** What hangs on a spot only: shown or left out as a whole, and a DM can decide it */
export type Held = Thing | PlacePart;
const isHeld = (part: DrawingPart): part is Held => part.kind === 'place' || isThing(part);
/** The corners of a thing, back to the first one; those of a text are as wide as its letters */
const closedCorners = (part: Thing): CellPoint[] => {
  const corners = cornersOf(part);
  return [...corners, corners[0]];
};

/** Tells the ids of the secret rooms a place, object or text stands in or reaches into. On a wall it belongs to an open room on the other side. */
function roomsAround(parts: readonly DrawingPart[]): (part: Held) => string[] {
  const rooms = parts.filter(isRoom).filter((room) => room.secret).map((room) => ({ id: room.id, ...roomsOf([room]) }));
  if (rooms.length === 0) return () => [];
  const open = openRoomsOf(parts);
  return (part) => {
    const edge = part.kind === 'place' ? [] : [...along(closedCorners(part))];
    return rooms
      .filter(({ depth, deep }) => {
        const here = depth(part);
        return (here !== null && (here > 0 || open.depth(part) === null)) || edge.some(deep);
      })
      .map(({ id }) => id);
  };
}
const isShownIn = ({ shownIn }: Held, rooms: readonly string[]): boolean => rooms.every((id) => shownIn?.includes(id));

export interface HeldPart {
  part: Held;
  /** Secret rooms it stands in or reaches into: `shownIn` once a DM shows it */
  rooms: string[];
  /** A DM shows it all the same */
  shown: boolean;
}

/**
 * Places, objects and texts that players' maps lack because of a secret room,
 * or show only because a DM said so. What is well inside with nothing past a
 * wall is no question: only the places there are named, because their names
 * would tell players of the room.
 */
export function heldBack(parts: readonly DrawingPart[]): HeldPart[] {
  const around = roomsAround(parts);
  const secret = secretRoomsOf(parts);
  return [...placesOf(parts), ...parts.filter(isThing).filter((part) => !part.secret)].flatMap((part) => {
    const rooms = around(part);
    if (rooms.length === 0) return [];
    const shown = isShownIn(part, rooms);
    const inside = part.kind !== 'place' && closedCorners(part).every((corner) => (secret.depth(corner) ?? 0) > 0);
    return inside && !shown ? [] : [{ part, rooms, shown }];
  });
}

/** Places of the world that don't go onto the finished map, neither for players nor in the part of DM roles: were they shown in the world later, they would come out by themselves */
export const placesHeldBack = (parts: readonly DrawingPart[]): Set<string> => new Set(heldBack(parts).flatMap(({ part, shown }) => (part.kind === 'place' && !shown ? [part.nodeId] : [])));

/** The parts of the players' picture, from the bottom to the top. Ground, paths and rooms that reach out of secret rooms are shown as a whole. */
export function pictureParts(parts: readonly DrawingPart[]): PicturePart[] {
  const [secret, open] = [secretRoomsOf(parts), openRoomsOf(parts)];
  const around = roomsAround(parts);
  const shown = parts.flatMap((part): PicturePart[] => {
    if (part.kind === 'place' || part.secret) return [];
    if (isThing(part)) {
      if (!isShownIn(part, around(part))) return [];
      const { shownIn: _shownIn, ...rest } = part;
      return [rest];
    }
    if (liesIn(part, secret, open)) return [];
    return [part.kind === 'room' ? { ...part, openings: part.openings.filter((opening) => !opening.secret) } : part];
  });
  return inDrawingOrder(shown);
}

/** What of a part players could notice inside a secret room: its edge, its way and what was rubbed out of it */
function waysOf(part: Exclude<PicturePart, Thing>): CellPoint[][] {
  const cuts = 'cuts' in part ? (part.cuts ?? []).map((cut) => cut.points) : [];
  return ['outline' in part ? closed(part.outline) : part.points, ...cuts];
}

/**
 * Parts players see although they reach into a secret room, so they could
 * tell that something is there. Also things on a wall between a secret and
 * an open room: only a person knows which side they were meant for. And an
 * open floor that is a secret room drawn a little larger. What `heldBack`
 * names is not named twice.
 */
export function reachingIntoSecret(parts: readonly DrawingPart[]): PicturePart[] {
  const secret = secretRoomsOf(parts);
  const around = roomsAround(parts);
  const frames = (part: PicturePart) => 'outline' in part && [...along(closed(part.outline))].every((point) => secret.near(point, FRAME * Math.SQRT2 + 0.001)) && secret.heldBy(part.outline);
  return pictureParts(parts).filter((part) => (isThing(part) ? secret.depth(part) !== null && around(part).length === 0 : frames(part) || waysOf(part).some((way) => [...along(way)].some(secret.deep))));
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
 * the other side. Things and places: `heldBack`.
 */
export function hiddenWithSecret(parts: readonly DrawingPart[]): PicturePart[] {
  const [secret, open] = [secretRoomsOf(parts), openRoomsOf(parts)];
  const within = (point: CellPoint) => (secret.depth(point) ?? 0) > 0;
  return parts.flatMap((part): PicturePart[] => {
    if (isHeld(part) || part.secret || !liesIn(part, secret, open)) return [];
    const edge = 'outline' in part ? [...along(closed(part.outline))] : [...along(part.points), ...sides(part.points, part.width / 2)];
    return edge.every(within) ? [] : [part];
  });
}
