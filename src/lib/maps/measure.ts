/**
 * Distances on a map (plan 09, phase 3): a way over several points, counted
 * in cells of the grid or as a straight line, and the scale from a known
 * distance. Measuring stays in the browser of whoever measures and knows only
 * points they chose: no place, hidden or not, takes part in it. The length in the
 * reader's units comes from `formatLength` (drawing/measures.ts). Pure.
 */
import { unitSystemFor } from '../ui/units';
import { cellAt, cellDistance, straightCells, type MapGrid, type Point } from './grid';
import { CELL_MAX, CELL_MIN, type MapPayload } from './map';

/** `grid`: from cell to cell, as figures move; `straight`: as the crow flies */
export const MEASURE_WAYS = ['grid', 'straight'] as const;
export type MeasureWay = (typeof MEASURE_WAYS)[number];
export type CellScale = NonNullable<MapPayload['cell']>;

/** Cells along a way; whole ones along the grid, unless its diagonals count exactly */
export function cellsAlong(grid: MapGrid & { exact?: true }, points: readonly Point[], way: MeasureWay): number {
  return points.slice(1).reduce((sum, point, index) => {
    const from = points[index];
    return sum + (way === 'grid' ? cellDistance(grid.shape, cellAt(grid, from), cellAt(grid, point), grid.exact) : straightCells(grid, from, point));
  }, 0);
}

/** The scale when the way between two points is known; null when it can't be stored */
export function scaleFrom(grid: MapGrid, from: Point, to: Point, known: CellScale): CellScale | null {
  const cells = straightCells(grid, from, to);
  if (cells <= 0) return null;
  // Three digits are finer than any hand on a map
  const value = Number((known.value / cells).toPrecision(3));
  return value >= CELL_MIN && value <= CELL_MAX ? { value, unit: known.unit } : null;
}

/** Feet of a metre and miles of a kilometre, as displays convert them (`FACTORS` in ui/units.ts) */
const PER_METRE = 1 / 0.3;
const PER_KILOMETRE = 1 / 1.6;

/** A length someone typed in the units they see, as it is stored: `far` for miles or kilometres, else feet or metres. Null when it can't be stored */
export function lengthFrom(typed: number, far: boolean, lang: string): CellScale | null {
  const metric = unitSystemFor(lang) === 'metric';
  const value = typed * (metric ? (far ? PER_KILOMETRE : PER_METRE) : 1);
  return value >= CELL_MIN && value <= CELL_MAX ? { value, unit: far ? 'mi' : 'ft' } : null;
}

/** A stored length as the reader would type it, rounded to what fits a field; the way back from `lengthFrom` */
export function typedLength({ value, unit }: CellScale, lang: string): { typed: number; far: boolean } {
  const far = unit === 'mi';
  const factor = unitSystemFor(lang) === 'metric' ? (far ? 1 / PER_KILOMETRE : 1 / PER_METRE) : 1;
  return { typed: Number((value * factor).toPrecision(4)), far };
}
