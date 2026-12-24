/**
 * Outlines of rooms and areas in a drawing (plan 20261224_plan_map_drawing.md,
 * section 2): corners, whose walls may be bent, or an oval. A circle is an
 * oval of equal width and height, a rectangle has four corners. Pure
 * geometry in cells; y goes down, as on the screen.
 */

export interface CellPoint {
  x: number;
  y: number;
}

export interface Corner extends CellPoint {
  /**
   * How far the wall to the next corner is bent: 1 is a half circle, missing
   * is straight. Positive bends to the left of the way, which is outwards
   * when the corners go clockwise.
   */
  bend?: number;
}

export type Outline = { shape: 'corners'; corners: Corner[] } | { shape: 'oval'; x: number; y: number; width: number; height: number; turn: number };

/** An oval has one wall that goes all the way around */
export const wallCount = (outline: Outline): number => (outline.shape === 'oval' ? 1 : outline.corners.length);

/** A spot of a wall and the direction the wall runs there, in degrees clockwise from the right */
export interface WallSpot extends CellPoint {
  turn: number;
}

const degrees = (x: number, y: number): number => ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;

function onArc(from: Corner, to: CellPoint, at: number): WallSpot {
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  const chord = Math.hypot(dx, dy);
  const bend = from.bend ?? 0;
  if (bend === 0 || chord === 0) return { x: from.x + dx * at, y: from.y + dy * at, turn: degrees(dx, dy) };
  const half = chord / 2;
  const radius = (half * (1 + bend * bend)) / (2 * bend);
  const sweep = 4 * Math.atan(bend);
  const angle = sweep * (at - 0.5);
  // Along the straight line between the corners, and away from it to the left
  const along = half + radius * Math.sin(angle);
  const away = bend * half - radius + radius * Math.cos(angle);
  const [ux, uy] = [dx / chord, dy / chord];
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  return { x: from.x + ux * along + uy * away, y: from.y + uy * along - ux * away, turn: degrees(ux * cos - uy * sin, uy * cos + ux * sin) };
}

/**
 * Where something sits in a wall: `at` runs from 0 to 1, from its corner to
 * the next one, and on an oval once around, clockwise from its right end. The
 * same place for the editor, the picture and the assistant.
 */
export function wallSpot(outline: Outline, wall: number, at: number): WallSpot {
  if (outline.shape === 'corners') {
    const { corners } = outline;
    return onArc(corners[wall % corners.length], corners[(wall + 1) % corners.length], at);
  }
  const angle = 2 * Math.PI * at;
  const turn = (outline.turn * Math.PI) / 180;
  const [a, b] = [outline.width / 2, outline.height / 2];
  const rotated = (x: number, y: number): CellPoint => ({ x: x * Math.cos(turn) - y * Math.sin(turn), y: x * Math.sin(turn) + y * Math.cos(turn) });
  const spot = rotated(a * Math.cos(angle), b * Math.sin(angle));
  const way = rotated(-a * Math.sin(angle), b * Math.cos(angle));
  return { x: outline.x + spot.x, y: outline.y + spot.y, turn: degrees(way.x, way.y) };
}

const OVAL_PIECES = 128;
const BEND_PIECES = 32;

/** The outline as straight pieces, close enough for painting and measuring */
export function outlinePoints(outline: Outline): CellPoint[] {
  const spots = (wall: number, count: number) =>
    Array.from({ length: count }, (_, index): CellPoint => {
      const { x, y } = wallSpot(outline, wall, index / count);
      return { x, y };
    });
  if (outline.shape === 'oval') return spots(0, OVAL_PIECES);
  return outline.corners.flatMap((corner, wall) => spots(wall, corner.bend ? BEND_PIECES : 1));
}

/** What the straight pieces cut off a round wall, as a share of the outline's size, with room to spare */
const CUT_OFF = 0.002;

/** How far a point is from a straight piece */
export function awayFrom(point: CellPoint, a: CellPoint, b: CellPoint): number {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const square = dx * dx + dy * dy;
  const at = square === 0 ? 0 : Math.min(1, Math.max(0, ((point.x - a.x) * dx + (point.y - a.y) * dy) / square));
  return Math.hypot(point.x - a.x - at * dx, point.y - a.y - at * dy);
}

/**
 * How deep a point lies inside, in cells: 0 on the wall and a hair beyond it,
 * null outside. An outline that crosses itself has no holes: the middle of a
 * star is inside (the fill rule "nonzero", which the painter has to use too).
 */
export function depthOf(outline: Outline): (point: CellPoint) => number | null {
  const points = outlinePoints(outline);
  const [xs, ys] = [points.map((point) => point.x), points.map((point) => point.y)];
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const near = CUT_OFF * Math.max(right - left, bottom - top);
  return (point) => {
    if (point.x < left - near || point.x > right + near || point.y < top - near || point.y > bottom + near) return null;
    let turns = 0;
    let wall = Infinity;
    for (const [index, a] of points.entries()) {
      const b = points[(index + 1) % points.length];
      wall = Math.min(wall, awayFrom(point, a, b));
      if (a.y > point.y !== b.y > point.y && point.x < a.x + ((point.y - a.y) * (b.x - a.x)) / (b.y - a.y)) turns += b.y > a.y ? 1 : -1;
    }
    if (wall <= near) return 0;
    return turns === 0 ? null : wall;
  };
}

/** Tells whether points lie inside. The wall counts as inside, also a hair beyond it. */
export function insideOf(outline: Outline): (point: CellPoint) => boolean {
  const depth = depthOf(outline);
  return (point) => depth(point) !== null;
}
