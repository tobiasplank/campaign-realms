/** Where a point set by hand comes to lie (plan 10, phase 2): on a place, a bend or a line close to it. Pure. */
import type { Point } from '../grid';
import { closestOn } from './graph';
import { onTenth, type RoadLine } from './roads';

const nearest = (points: readonly Point[], spot: Point, reach: number): Point | null => {
  let best: { point: Point; away: number } | null = null;
  for (const point of points) {
    const away = Math.hypot(point.x - spot.x, point.y - spot.y);
    if (away <= (best?.away ?? reach)) best = { point, away };
  }
  return best?.point ?? null;
};

/** `reach`: how close it has to be, in map pixels. Whoever draws an open line leaves hidden places and lines out, or its bend would tell of them. */
export function snapped(spot: Point, reach: number, places: readonly Point[], lines: readonly RoadLine[]): Point {
  const fixed = nearest(places, spot, reach) ?? nearest(lines.flatMap(({ points }) => points), spot, reach);
  if (fixed) return onTenth(fixed);
  const on = closestOn(lines, spot);
  return onTenth(on && on.distance <= reach ? on : spot);
}
