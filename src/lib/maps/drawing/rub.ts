/**
 * The eraser of drawn maps (plan 20261224_plan_map_drawing.md, section 2).
 *
 * Rubbing out changes the strokes and areas under the eraser; it leaves no
 * part of its own behind. An eraser that lay over them as a part would have
 * to be hidden in a secret room, and what it rubbed out would show again in
 * the players' picture; shown, it would draw the room for them. A part keeps
 * what was rubbed out of it instead of being cut to pieces, because an eraser
 * narrower than a stroke leaves an edge that no shorter stroke has.
 */
import { awayFrom, insideOf, outlinePoints, type CellPoint } from './outline';
import { DRAWING_LIMITS, type AreaPart, type Cut, type StrokePart } from './parts';

const pieces = (points: readonly CellPoint[], closed = false): [CellPoint, CellPoint][] => {
  if (points.length === 1) return [[points[0], points[0]]];
  const open = points.slice(1).map((point, index): [CellPoint, CellPoint] => [points[index], point]);
  return closed ? [...open, [points[points.length - 1], points[0]]] : open;
};

const distance = (point: CellPoint, way: readonly [CellPoint, CellPoint][]): number => way.reduce((least, [a, b]) => Math.min(least, awayFrom(point, a, b)), Infinity);

const crosses = ([a, b]: [CellPoint, CellPoint], [c, d]: [CellPoint, CellPoint]): boolean => {
  const side = (p: CellPoint, q: CellPoint, r: CellPoint) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
};

/** Two ways come closer than `reach` */
const meet = (one: readonly [CellPoint, CellPoint][], other: readonly [CellPoint, CellPoint][], reach: number): boolean =>
  one.some((piece) => other.some((against) => crosses(piece, against))) ||
  one.some(([a, b]) => Math.min(distance(a, other), distance(b, other)) < reach) ||
  other.some(([a, b]) => Math.min(distance(a, one), distance(b, one)) < reach);

/** Every bit of the stroke lies under one full piece of the eraser, so nothing of it is left to see */
function covers(cut: Cut, stroke: StrokePart): boolean {
  const reach = (cut.width / 2) * (1 - cut.soft / 100) - stroke.width / 2;
  const eraser = pieces(cut.points);
  // The room under one straight piece is convex: with both ends the whole way between them is in it
  return reach >= 0 && pieces(stroke.points).every(([a, b]) => eraser.some(([from, to]) => awayFrom(a, from, to) <= reach && awayFrom(b, from, to) <= reach));
}

/**
 * The part with this cut: the same object when the eraser didn't touch it,
 * null when nothing of a stroke is left (then it is deleted), `'full'` when
 * the part can't keep more cuts.
 */
export function rubOut<T extends StrokePart | AreaPart>(part: T, cut: Cut): T | null | 'full' {
  const eraser = pieces(cut.points);
  if (part.kind === 'stroke') {
    if (!meet(pieces(part.points), eraser, (part.width + cut.width) / 2)) return part;
    if (covers(cut, part)) return null;
  } else {
    if (!cut.points.some(insideOf(part.outline)) && !meet(pieces(outlinePoints(part.outline), true), eraser, cut.width / 2)) return part;
  }
  const cuts = [...(part.cuts ?? []), cut];
  if (cuts.length > DRAWING_LIMITS.cuts || cuts.reduce((sum, { points }) => sum + points.length, 0) > DRAWING_LIMITS.cutPoints) return 'full';
  return { ...part, cuts };
}
