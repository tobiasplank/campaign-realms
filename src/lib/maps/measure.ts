/**
 * Distances on a map (plan 09, phase 3): a way over several points, counted
 * in cells of the grid or as a straight line, and the scale from a known
 * distance. Measuring stays in the browser of whoever measures and knows only
 * points they chose: no place, hidden or not, takes part in it. Pure.
 */
import { cellAt, cellDistance, type MapGrid, type Point } from './grid';
import { CELL_MAX, CELL_MIN, type MapPayload } from './map';

/** `grid`: from cell to cell, as figures move; `straight`: as the crow flies */
export const MEASURE_WAYS = ['grid', 'straight'] as const;
export type MeasureWay = (typeof MEASURE_WAYS)[number];
export type CellScale = NonNullable<MapPayload['cell']>;

const FEET_PER_MILE = 5280;

/** Cells along a way; whole ones along the grid */
export function cellsAlong(grid: MapGrid, points: readonly Point[], way: MeasureWay): number {
  return points.slice(1).reduce((sum, point, index) => {
    const from = points[index];
    return sum + (way === 'grid' ? cellDistance(grid.shape, cellAt(grid, from), cellAt(grid, point)) : Math.hypot(point.x - from.x, point.y - from.y) / grid.size);
  }, 0);
}

export interface Length {
  value: number;
  unit: 'foot' | 'mile';
}

/** The real length of so many cells; miles below a tenth are told in feet */
export function lengthOf(cells: number, { value, unit }: CellScale): Length {
  const length = cells * value;
  if (unit === 'ft') return { value: length, unit: 'foot' };
  return length > 0 && length < 0.1 ? { value: length * FEET_PER_MILE, unit: 'foot' } : { value: length, unit: 'mile' };
}

/** The scale when the way between two points is known; null when it can't be stored */
export function scaleFrom(grid: MapGrid, from: Point, to: Point, known: CellScale): CellScale | null {
  const cells = Math.hypot(to.x - from.x, to.y - from.y) / grid.size;
  if (cells <= 0) return null;
  // Three digits are finer than any hand on a map
  const value = Number((known.value / cells).toPrecision(3));
  return value >= CELL_MIN && value <= CELL_MAX ? { value, unit: known.unit } : null;
}
