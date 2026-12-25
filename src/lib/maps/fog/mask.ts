/**
 * What a group has uncovered of a map (plan 20261225_plan_map_fog.md, step 1):
 * a coarse mask over the picture. Its cells are equally large on every map:
 * their size would tell players how large the map is. `mask` is what DM roles
 * uncovered; `shownCells` is what players get of it, `RIM` cells less at every
 * edge, because pictures are compressed in blocks of 16 px and a pixel can
 * carry a trace of its neighbours. Pure.
 */
import type { Point } from '../grid';
import { TILE_EDGE, type MapSize, type TileAt } from '../tiles';

/** Pixels of a cell; tiles hold whole ones */
export const FOG_CELL = 8;
/** Cells kept back at the edge of what is uncovered */
const RIM = 2;

export interface FogMask {
  /** Size of the map in pixels */
  size: MapSize;
  columns: number;
  rows: number;
  /** 1 for uncovered cells, row by row */
  open: Uint8Array;
}

/** All of these are given in pixels of the map */
export type FogShape =
  | { kind: 'brush'; points: readonly Point[]; radius: number }
  | { kind: 'box'; from: Point; to: Point }
  | { kind: 'round'; from: Point; to: Point }
  | { kind: 'area'; points: readonly Point[] }
  | { kind: 'all' };

export function coveredMask({ width, height }: MapSize): FogMask {
  const [columns, rows] = [Math.ceil(width / FOG_CELL), Math.ceil(height / FOG_CELL)];
  return { size: { width, height }, columns, rows, open: new Uint8Array(columns * rows) };
}

/** Squared distance of a point from the line between two others */
function distance(x: number, y: number, a: Point, b: Point): number {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const length = dx * dx + dy * dy;
  const along = length === 0 ? 0 : Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / length));
  return (x - a.x - along * dx) ** 2 + (y - a.y - along * dy) ** 2;
}

/** Even-odd rule, so a lasso that crosses itself has a hole, as it looks while drawing */
function within(x: number, y: number, points: readonly Point[]): boolean {
  let inside = false;
  for (let index = 0, before = points.length - 1; index < points.length; before = index, index += 1) {
    const [a, b] = [points[index], points[before]];
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** The mask after a stroke; cells whose middle lies in the shape change */
export function withShape(mask: FogMask, shape: FogShape, uncover: boolean): FogMask {
  const value = uncover ? 1 : 0;
  if (shape.kind === 'all') return { ...mask, open: new Uint8Array(mask.open.length).fill(value) };
  const { columns, rows } = mask;
  const open = mask.open.slice();
  /** Changes the cells of a box for which `inside` says yes */
  const change = (left: number, top: number, right: number, bottom: number, inside: (x: number, y: number) => boolean) => {
    for (let row = Math.max(0, Math.floor(top / FOG_CELL)); row < Math.min(rows, Math.ceil(bottom / FOG_CELL)); row += 1) {
      for (let column = Math.max(0, Math.floor(left / FOG_CELL)); column < Math.min(columns, Math.ceil(right / FOG_CELL)); column += 1) {
        if (inside((column + 0.5) * FOG_CELL, (row + 0.5) * FOG_CELL)) open[row * columns + column] = value;
      }
    }
  };
  if (shape.kind === 'brush') {
    const { points, radius } = shape;
    // Piece by piece: a long stroke crosses the map, its pieces are short
    points.forEach((point, index) => {
      const from = points[Math.max(0, index - 1)];
      change(Math.min(from.x, point.x) - radius, Math.min(from.y, point.y) - radius, Math.max(from.x, point.x) + radius, Math.max(from.y, point.y) + radius, (x, y) => distance(x, y, from, point) <= radius * radius);
    });
    return { ...mask, open };
  }
  const points = shape.kind === 'area' ? shape.points : [shape.from, shape.to];
  if (points.length === 0) return mask;
  const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)];
  // One by one: a lasso can have more points than a call takes arguments
  const [least, most] = [(values: number[]) => values.reduce((a, b) => Math.min(a, b)), (values: number[]) => values.reduce((a, b) => Math.max(a, b))];
  const [left, top, right, bottom] = [least(xs), least(ys), most(xs), most(ys)];
  const [middleX, middleY, halfX, halfY] = [(left + right) / 2, (top + bottom) / 2, (right - left) / 2, (bottom - top) / 2];
  change(left, top, right, bottom, (x, y) => {
    if (shape.kind === 'area') return within(x, y, points);
    if (shape.kind === 'round') return ((x - middleX) / halfX) ** 2 + ((y - middleY) / halfY) ** 2 <= 1;
    return x >= left && x <= right && y >= top && y <= bottom;
  });
  return { ...mask, open };
}

/** What two groups know together ("Share knowledge"); both masks belong to the same map */
export function joined(one: FogMask, other: FogMask): FogMask {
  if (one.size.width !== other.size.width || one.size.height !== other.size.height) throw new Error('masks of different maps');
  return { ...one, open: one.open.map((value, index) => value | other.open[index]) };
}

/** What players get: open cells with open cells all around them; the rim of the map hides nothing */
export function shownCells({ columns, rows, open }: FogMask): Uint8Array {
  /** Cells whose neighbours in one direction are all open: first along the rows, then along the columns */
  const narrowed = (cells: Uint8Array, lines: number, line: number, length: number, step: number): Uint8Array => {
    const kept = cells.slice();
    for (let index = 0; index < lines; index += 1) {
      const start = index * line;
      for (let at = 0; at < length; at += 1) {
        for (let near = Math.max(0, at - RIM); near <= Math.min(length - 1, at + RIM); near += 1) if (!cells[start + near * step]) kept[start + at * step] = 0;
      }
    }
    return kept;
  };
  return narrowed(narrowed(open, rows, columns, columns, 1), columns, 1, rows, columns);
}

/** Whether players see this point of the map */
export function showsPoint({ size, columns, rows }: FogMask, shown: Uint8Array, { x, y }: Point): boolean {
  if (!(x >= 0 && y >= 0 && x <= size.width && y <= size.height)) return false;
  // The right and lower rim belong to the last cell
  const [column, row] = [Math.min(columns - 1, Math.floor(x / FOG_CELL)), Math.min(rows - 1, Math.floor(y / FOG_CELL))];
  return shown[row * columns + column] === 1;
}

export type TileState = 'closed' | 'partly' | 'open';

/** How much players see of a tile of level 0 */
export function tileState({ columns, rows }: FogMask, shown: Uint8Array, { x, y }: Pick<TileAt, 'x' | 'y'>): TileState {
  const side = TILE_EDGE / FOG_CELL;
  let [seen, hidden] = [false, false];
  for (let row = y * side; row < Math.min(rows, (y + 1) * side); row += 1) {
    for (let column = x * side; column < Math.min(columns, (x + 1) * side); column += 1) {
      if (shown[row * columns + column]) seen = true;
      else hidden = true;
      if (seen && hidden) return 'partly';
    }
  }
  return seen ? 'open' : 'closed';
}

const BITS = 8;

/** Eight cells a byte, for storing */
export function packedCells(cells: Uint8Array): Uint8Array {
  const packed = new Uint8Array(Math.ceil(cells.length / BITS));
  cells.forEach((value, index) => {
    if (value) packed[index >> 3] |= 1 << (index & 7);
  });
  return packed;
}

/** Null unless the bytes are exactly those of this many cells */
export function unpackedCells(packed: Uint8Array, count: number): Uint8Array | null {
  if (packed.length !== Math.ceil(count / BITS)) return null;
  const cells = Uint8Array.from({ length: count }, (_, index) => (packed[index >> 3] >> (index & 7)) & 1);
  // Bits behind the last cell stay empty, so two equal masks are stored equally
  return packedCells(cells).every((byte, index) => byte === packed[index]) ? cells : null;
}
