/**
 * Where figures stand and how large they are (plan 20261227_plan_map_figures.md,
 * section 2). Sizes in cells follow the SRD 5.2.1 (Creature Size and Space);
 * without a grid the map says how many pixels count as a cell. Pure.
 */
import type { Size } from '../../srd/vocabulary';
import { cellAt, cellCenter, cellCorners, cellDistance, cellHeight, type Cell, type MapGrid, type Point } from '../grid';
import type { MapSize } from '../tiles';

/** Cells across */
export const CELLS_ACROSS: Record<Size, number> = { tiny: 0.5, small: 1, medium: 1, large: 2, huge: 3, gargantuan: 4 };

/** Pixels of the map across a figure; on uneven scans the narrower side counts, so it stays inside its cells */
export const figureWidth = (grid: MapGrid | null, bare: number, size: Size): number => CELLS_ACROSS[size] * (grid ? Math.min(grid.size, cellHeight(grid)) : bare);

const nearest = (points: readonly Point[], to: Point): Point =>
  points.reduce((best, point) => (Math.hypot(point.x - to.x, point.y - to.y) < Math.hypot(best.x - to.x, best.y - to.y) ? point : best));

/**
 * Where a figure lands that is put down at a point. Squares: in the middle of
 * a cell, with an even number of cells across on a corner, and Tiny ones in a
 * quarter, so four share a cell. Hexagons: always in the middle. Without a
 * grid where it was put.
 */
export function landing(grid: MapGrid | null, size: Size, at: Point): Point {
  if (!grid) return at;
  const cell = cellAt(grid, at);
  const middle = cellCenter(grid, cell);
  if (grid.shape !== 'square') return middle;
  if (size === 'tiny') return nearest(cellCorners(grid, cell).map((corner) => ({ x: (corner.x + middle.x) / 2, y: (corner.y + middle.y) / 2 })), at);
  return CELLS_ACROSS[size] % 2 === 0 ? nearest(cellCorners(grid, cell), at) : middle;
}

const RINGS_MAX = 12;

/** Cells around one, the nearest first */
function around(grid: MapGrid, middle: Cell): Cell[] {
  const cells: Cell[] = [];
  for (let a = -RINGS_MAX; a <= RINGS_MAX; a += 1) for (let b = -RINGS_MAX; b <= RINGS_MAX; b += 1) cells.push({ a: middle.a + a, b: middle.b + b });
  const from = cellCenter(grid, middle);
  const far = new Map(cells.map((cell) => {
    const { x, y } = cellCenter(grid, cell);
    return [cell, { steps: cellDistance(grid.shape, middle, cell), straight: Math.hypot(x - from.x, y - from.y) }];
  }));
  const of = (cell: Cell) => far.get(cell) ?? { steps: 0, straight: 0 };
  return cells.sort((one, other) => of(one).steps - of(other).steps || of(one).straight - of(other).straight || one.b - other.b || one.a - other.a);
}

/**
 * Spots for several figures around a point, in their order, none on another
 * one and none beside the map. `taken` are figures that stand there already.
 * Where all is full, the rest stands at the point itself.
 */
export function spotsAround(grid: MapGrid | null, bare: number, map: MapSize, at: Point, sizes: readonly Size[], taken: readonly (Point & { size: Size })[] = []): Point[] {
  // Without a grid they stand as if there were one of their size
  const raster: MapGrid = grid ?? { shape: 'square', size: bare, originX: at.x, originY: at.y };
  const placed = taken.map((figure) => ({ ...figure, half: figureWidth(raster, bare, figure.size) / 2 }));
  const cells = around(raster, cellAt(raster, at));
  return sizes.map((size) => {
    const half = figureWidth(raster, bare, size) / 2;
    const free = ({ x, y }: Point): boolean =>
      x >= 0 && y >= 0 && x <= map.width && y <= map.height && placed.every((other) => Math.hypot(other.x - x, other.y - y) > (other.half + half) * 0.95);
    const spot = cells.map((cell) => landing(raster, size, cellCenter(raster, cell))).find(free) ?? landing(raster, size, at);
    placed.push({ ...spot, size, half });
    return spot;
  });
}
