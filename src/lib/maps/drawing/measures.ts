/**
 * How large a drawn map is (plan 20261224_plan_map_drawing.md, step 6): the
 * areas a new map can show, real lengths of its cells, and the lines of its
 * grid. A cell is a square with the edge 1; hexagons are laid over the same
 * plane, so parts stand the same with every grid.
 */
import { formatMeasure, unitSystemFor } from '../../ui/units';
import { cellAt, cellCenter, cellCorners, type GridShape, type MapGrid } from '../grid';
import { inkScale } from '../view/names';
import type { CellPoint } from './outline';
import type { DrawingSettings } from './settings';

type CellLength = NonNullable<DrawingSettings['cell']>;

export interface Area {
  width: number;
  height: number;
  cell: CellLength;
}

export const AREAS = {
  house: { width: 32, height: 20, cell: { value: 5, unit: 'ft' } },
  village: { width: 200, height: 125, cell: { value: 5, unit: 'ft' } },
  town: { width: 100, height: 64, cell: { value: 50, unit: 'ft' } },
  region: { width: 100, height: 64, cell: { value: 0.5, unit: 'mi' } },
  continent: { width: 100, height: 64, cell: { value: 25, unit: 'mi' } },
} as const satisfies Record<string, Area>;
export type AreaName = keyof typeof AREAS;
export const AREA_NAMES = ['house', 'village', 'town', 'region', 'continent'] as const satisfies readonly AreaName[];

/** What a cell can stand for in a size of one's own */
export const CELL_LENGTHS = [
  { value: 5, unit: 'ft' },
  { value: 10, unit: 'ft' },
  { value: 50, unit: 'ft' },
  { value: 100, unit: 'ft' },
  { value: 0.5, unit: 'mi' },
  { value: 1, unit: 'mi' },
  { value: 6, unit: 'mi' },
  { value: 25, unit: 'mi' },
] as const satisfies readonly CellLength[];

/** Cells of a side a member can choose; more would be neither painted nor stored in good time */
export const SIDE = { least: 4, most: 250 } as const;

export const sameCell = (one: CellLength, other: CellLength): boolean => one.value === other.value && one.unit === other.unit;

/** How long a cell is in the world */
export const cellMetres = ({ value, unit }: CellLength): number => value * (unit === 'mi' ? 1600 : 0.3);

/** Height of the letters of a place's name, in cells (view/names.ts, `.realm-map-name`): what is written on the map starts as large */
export const nameSize = (size: { width: number; height: number }): number => 22 * inkScale(size);

const FEET_PER_MILE = 5280;
const KILOMETRES_PER_MILE = 1.6;

/** A length on the map in the reader's units, long ones in miles or kilometres */
export function formatLength(cells: number, cell: CellLength, lang: string, digits = 1): string {
  const length = cells * cell.value;
  if (cell.unit === 'mi') return formatMeasure(length, 'mile', lang, digits);
  const metres = length * 0.3;
  if (unitSystemFor(lang) === 'metric') return metres < 1000 ? formatMeasure(length, 'foot', lang, digits) : formatMeasure(metres / 1000 / KILOMETRES_PER_MILE, 'mile', lang, digits);
  return length < FEET_PER_MILE ? formatMeasure(length, 'foot', lang, digits) : formatMeasure(length / FEET_PER_MILE, 'mile', lang, digits);
}

const HALF_ROOT = Math.sqrt(3) / 2;
/** The grid over the cells: its first cell lies in the upper left corner, neighbours are one cell apart */
export function gridLines(shape: GridShape): MapGrid {
  if (shape === 'square') return { shape, size: 1, originX: 0.5, originY: 0.5 };
  const corner = 0.5 / HALF_ROOT;
  return shape === 'hex_point' ? { shape, size: 1, originX: 0.5, originY: corner } : { shape, size: 1, originX: corner, originY: 0.5 };
}

/** The nearest corner of the grid; on hexagons also the middle of one */
export function snappedTo(shape: GridShape, point: CellPoint): CellPoint {
  if (shape === 'square') return { x: Math.round(point.x) + 0, y: Math.round(point.y) + 0 };
  const grid = gridLines(shape);
  const cell = cellAt(grid, point);
  const distance = (spot: CellPoint) => Math.hypot(spot.x - point.x, spot.y - point.y);
  return [cellCenter(grid, cell), ...cellCorners(grid, cell)].reduce((best, spot) => (distance(spot) < distance(best) ? spot : best));
}
