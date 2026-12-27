/**
 * The grid of a map (plan 09, phase 3): squares and both kinds of hexagon,
 * where a point lies, distances in cells and fitting to a printed grid. All
 * lengths are map pixels; `size` is the distance between the centers of two
 * neighbouring cells, so squares and hexagons are set the same way. A scan
 * that is a little squeezed has a `stretch`: how much higher than wide its
 * cells are. Everything here knows it, so callers never count it in. Pure.
 */

export const GRID_SHAPES = ['square', 'hex_point', 'hex_flat'] as const;
export type GridShape = (typeof GRID_SHAPES)[number];

export interface MapGrid {
  shape: GridShape;
  /** Distance between neighbouring cells */
  size: number;
  /** Center of cell 0, 0 */
  originX: number;
  originY: number;
  /** Height of a cell over its width where the two differ; missing for even cells */
  stretch?: number;
}

export interface Point {
  x: number;
  y: number;
}

/** Column and row of a square; axial coordinates q and r of a hexagon */
export interface Cell {
  a: number;
  b: number;
}

const ROOT = Math.sqrt(3);
/** Map pixels; smaller cells are no grid anybody could see */
export const SIZE_MIN = 4;
/** Slightly uneven scans; more is a picture taken at an angle, which no grid fits */
export const [STRETCH_MIN, STRETCH_MAX] = [0.8, 1.25];
/** Less than this over a whole map is nothing a hand could see */
const EVEN = 0.0005;

/** Distance between neighbouring cells from top to bottom */
export const cellHeight = ({ size, stretch = 1 }: MapGrid): number => size * stretch;

/** The grid with another width and height of its cells, or null when no scan is that uneven */
function sized<T extends MapGrid>({ stretch: _, ...grid }: T, width: number, height: number): (Omit<T, 'stretch'> & { stretch?: number }) | null {
  const stretch = height / width;
  if (!(width >= SIZE_MIN && height >= SIZE_MIN && stretch >= STRETCH_MIN && stretch <= STRETCH_MAX)) return null;
  return { ...grid, size: width, ...(Math.abs(stretch - 1) < EVEN ? {} : { stretch }) };
}

export function cellCenter(grid: MapGrid, { a, b }: Cell): Point {
  const { size, originX, originY } = grid;
  const height = cellHeight(grid);
  if (grid.shape === 'square') return { x: originX + a * size, y: originY + b * height };
  if (grid.shape === 'hex_point') return { x: originX + (a + b / 2) * size, y: originY + ((b * ROOT) / 2) * height };
  return { x: originX + ((a * ROOT) / 2) * size, y: originY + (b + a / 2) * height };
}

/** -0 and 0 are the same cell */
const whole = (value: number): number => Math.round(value) + 0;

export function cellAt(grid: MapGrid, point: Point): Cell {
  const x = (point.x - grid.originX) / grid.size;
  const y = (point.y - grid.originY) / cellHeight(grid);
  if (grid.shape === 'square') return { a: whole(x), b: whole(y) };
  const q = grid.shape === 'hex_point' ? x - y / ROOT : (2 * x) / ROOT;
  const r = grid.shape === 'hex_point' ? (2 * y) / ROOT : y - x / ROOT;
  // Round to the nearest hexagon: the coordinate that moved most follows from the other two
  const s = -q - r;
  const [roundQ, roundR, roundS] = [whole(q), whole(r), whole(s)];
  const [offQ, offR, offS] = [Math.abs(roundQ - q), Math.abs(roundR - r), Math.abs(roundS - s)];
  if (offQ > offR && offQ > offS) return { a: -roundR - roundS + 0, b: roundR };
  if (offR > offS) return { a: roundQ, b: -roundQ - roundS + 0 };
  return { a: roundQ, b: roundR };
}

/** Cells between two cells; diagonals of squares count as one cell (SRD 5.2.1, playing on a grid), with `exact` as long as they are */
export function cellDistance(shape: GridShape, from: Cell, to: Cell, exact = false): number {
  const a = to.a - from.a;
  const b = to.b - from.b;
  if (shape === 'square' && exact) return Math.hypot(a, b);
  return shape === 'square' ? Math.max(Math.abs(a), Math.abs(b)) : (Math.abs(a) + Math.abs(b) + Math.abs(a + b)) / 2;
}

/** Cells between two points as the crow flies */
export const straightCells = (grid: MapGrid, from: Point, to: Point): number => Math.hypot((to.x - from.x) / grid.size, (to.y - from.y) / cellHeight(grid));

/** Corners of a cell, clockwise */
export function cellCorners(grid: MapGrid, cell: Cell): Point[] {
  const center = cellCenter(grid, cell);
  if (grid.shape === 'square') {
    const [halfWidth, halfHeight] = [grid.size / 2, cellHeight(grid) / 2];
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => ({ x: center.x + x * halfWidth, y: center.y + y * halfHeight }));
  }
  const radius = grid.size / ROOT;
  const turn = grid.shape === 'hex_point' ? Math.PI / 6 : 0;
  return Array.from({ length: 6 }, (_, index) => {
    const angle = turn + (index * Math.PI) / 3;
    return { x: center.x + radius * Math.cos(angle), y: center.y + radius * (grid.stretch ?? 1) * Math.sin(angle) };
  });
}

/**
 * Squares fitted to a printed grid: the member drags a frame over
 * `columns` x `rows` printed cells (any number, so small or plain maps work
 * as well). Null when the frame is too small to say anything. With `uneven`
 * width and height count for themselves; null when no scan is that uneven.
 */
export function fitSquares(frame: { x: number; y: number; width: number; height: number }, columns: number, rows: number, uneven = false): MapGrid | null {
  if (columns < 1 || rows < 1 || frame.width <= 0 || frame.height <= 0) return null;
  if (uneven) {
    const [width, height] = [frame.width / columns, frame.height / rows];
    return sized({ shape: 'square', size: width, originX: frame.x + width / 2, originY: frame.y + height / 2 }, width, height);
  }
  // The longer side carries the smaller error of the hand
  const size = (frame.width + frame.height) / (columns + rows);
  if (size < SIZE_MIN) return null;
  const middleX = frame.x + frame.width / 2 - (columns * size) / 2;
  const middleY = frame.y + frame.height / 2 - (rows * size) / 2;
  return { shape: 'square', size, originX: middleX + size / 2, originY: middleY + size / 2 };
}

/**
 * Hexagons fitted to a printed row: the member drags a line from the center
 * of one hexagon to the center of another of the same row (upright hexagons)
 * or column (flat ones) and says how many steps lie between them.
 */
export function fitHexes(shape: Exclude<GridShape, 'square'>, from: Point, to: Point, steps: number): MapGrid | null {
  if (!Number.isInteger(steps) || steps < 1) return null;
  // Rows never slant, so only the way along them counts
  const size = Math.abs(shape === 'hex_point' ? to.x - from.x : to.y - from.y) / steps;
  return size < SIZE_MIN ? null : { shape, size, originX: from.x, originY: from.y };
}

/**
 * A small error of the first frame grows with every cell. The member moves a
 * line of the grid at the far end onto the printed one: `from` is where the
 * grid shows it, `to` where it is printed. Cell 0, 0 stays where it is, the
 * number of cells between them too. Null when that would change the size by
 * half a cell or more over the way, because another line is meant then.
 * With `uneven` width and height are corrected each for itself, which needs
 * a point at least a cell away in both directions.
 */
export function refined(grid: MapGrid, from: Point, to: Point, uneven = false): MapGrid | null {
  const way = { x: from.x - grid.originX, y: from.y - grid.originY };
  const length = Math.hypot(way.x, way.y);
  if (length < grid.size || Math.hypot(to.x - from.x, to.y - from.y) >= grid.size / 2) return null;
  if (uneven) {
    if (Math.abs(way.x) < grid.size || Math.abs(way.y) < cellHeight(grid)) return null;
    return sized(grid, grid.size * (1 + (to.x - from.x) / way.x), cellHeight(grid) * (1 + (to.y - from.y) / way.y));
  }
  // The part of the move along the way; what goes across it says nothing about the size
  const size = grid.size * (1 + ((to.x - from.x) * way.x + (to.y - from.y) * way.y) / (length * length));
  return size < SIZE_MIN ? null : { ...grid, size };
}

/** Where a hand sees best how far the grid is off: a crossing of its lines (the middle of a hexagon) near the corner of the map farthest from cell 0, 0 */
export function farCorner(grid: MapGrid, { width, height }: { width: number; height: number }): Point {
  // Not at the very edge, where printed lines often end
  const [besideX, besideY] = [Math.min(1.5 * grid.size, width / 4), Math.min(1.5 * cellHeight(grid), height / 4)];
  const [x, y] = [grid.originX > width / 2 ? besideX : width - besideX, grid.originY > height / 2 ? besideY : height - besideY];
  const cell = cellAt(grid, { x, y });
  return grid.shape === 'square' ? cellCorners(grid, cell)[0] : cellCenter(grid, cell);
}

/** The same grid with cell 0, 0 near the top left corner, so two equal grids are stored equally */
export function normalized(grid: MapGrid): MapGrid {
  const first = cellCenter(grid, cellAt(grid, { x: 0, y: 0 }));
  return { ...grid, originX: first.x, originY: first.y };
}

/** A fitted grid with the look of the one before; cells that are even again lose their stretch */
export function laidLike<T extends MapGrid>({ stretch: _, ...look }: T, fit: MapGrid): Omit<T, 'stretch'> & MapGrid {
  return { ...look, ...fit };
}
