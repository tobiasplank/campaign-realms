/**
 * The edge of the fog (plan 20261225_plan_map_fog.md, section 2): how much of
 * the map every cell lets through. It always lies inside what is seen, so it
 * is only drawn: nothing hidden reaches the page. Pure.
 */
import type { FogLook } from '../map';
import type { FogCells } from './scene';

/** A cell around the picture on every side, so its edge melts, too */
export const RIM_CELLS = 1;

export interface FogShape {
  /** With the rim */
  columns: number;
  rows: number;
  /** 0 to 255: how much of the map shows */
  hole: Uint8ClampedArray;
  /** For parchment: how burnt its edge is, and the shadow it throws on the map */
  rim: Uint8ClampedArray | null;
  shadow: Uint8ClampedArray | null;
}

const step = (low: number, high: number, value: number): number => {
  const t = Math.min(1, Math.max(0, (value - low) / (high - low)));
  return t * t * (3 - 2 * t);
};

/** Distance of every cell with `value` to the next one without, in cells */
function distances(cells: Uint8Array, value: 0 | 1, columns: number, rows: number, outside: number): Float32Array {
  const far = columns + rows;
  const found = Float32Array.from(cells, (cell) => (cell === value ? far : 0));
  const beyond = outside === value ? far : 0;
  const at = (column: number, row: number) => (column < 0 || row < 0 || column >= columns || row >= rows ? beyond : found[row * columns + column]);
  const pass = (forward: boolean) => {
    const turn = forward ? 1 : -1;
    for (let r = 0; r < rows; r += 1) {
      const row = forward ? r : rows - 1 - r;
      for (let c = 0; c < columns; c += 1) {
        const column = forward ? c : columns - 1 - c;
        const index = row * columns + column;
        if (found[index] === 0) continue;
        found[index] = Math.min(found[index], at(column - turn, row) + 1, at(column, row - turn) + 1, at(column - turn, row - turn) + 1.4, at(column + turn, row - turn) + 1.4);
      }
    }
  };
  pass(true);
  pass(false);
  return found;
}

const BLOCK = 8;

/** The widest spot near a cell: a narrow way keeps its middle clear, a wide one gets a wide soft edge */
function widths(inside: Float32Array, columns: number, rows: number): (column: number, row: number) => number {
  const [across, down] = [Math.ceil(columns / BLOCK), Math.ceil(rows / BLOCK)];
  const most = new Float32Array(across * down);
  inside.forEach((value, index) => {
    const block = Math.floor(Math.floor(index / columns) / BLOCK) * across + Math.floor((index % columns) / BLOCK);
    if (value > most[block]) most[block] = value;
  });
  const near = Float32Array.from(most, (_, index) => {
    let widest = 0;
    const [column, row] = [index % across, Math.floor(index / across)];
    for (let y = Math.max(0, row - 1); y <= Math.min(down - 1, row + 1); y += 1) for (let x = Math.max(0, column - 1); x <= Math.min(across - 1, column + 1); x += 1) widest = Math.max(widest, most[y * across + x]);
    return widest;
  });
  return (column, row) => {
    const [x, y] = [Math.max(0, Math.min(across - 1, (column + 0.5) / BLOCK - 0.5)), Math.max(0, Math.min(down - 1, (row + 0.5) / BLOCK - 0.5))];
    const [x0, y0] = [Math.floor(x), Math.floor(y)];
    const [x1, y1] = [Math.min(across - 1, x0 + 1), Math.min(down - 1, y0 + 1)];
    const upper = near[y0 * across + x0] * (1 - x + x0) + near[y0 * across + x1] * (x - x0);
    return upper * (1 - y + y0) + (near[y1 * across + x0] * (1 - x + x0) + near[y1 * across + x1] * (x - x0)) * (y - y0);
  };
}

/** The same for the same spot, so that the edge doesn't move when more is uncovered beside it */
function wave(column: number, row: number, size: number): number {
  const hash = (x: number, y: number) => {
    let value = Math.imul(x, 374761393) + Math.imul(y, 668265263) + size * 1274126177;
    value = Math.imul(value ^ (value >>> 13), 1274126177);
    return ((value ^ (value >>> 16)) >>> 0) / 2 ** 32;
  };
  const [x, y] = [column / size, row / size];
  const [x0, y0] = [Math.floor(x), Math.floor(y)];
  const [fx, fy] = [step(0, 1, x - x0), step(0, 1, y - y0)];
  const upper = hash(x0, y0) * (1 - fx) + hash(x0 + 1, y0) * fx;
  return upper * (1 - fy) + (hash(x0, y0 + 1) * (1 - fx) + hash(x0 + 1, y0 + 1) * fx) * fy - 0.5;
}

/** Cells: the softest edge of clouds, the burnt edge of parchment and its shadow */
const SOFT_MAX = 7;
const BURNT = 5;
const SHADE = 3;

export interface FogEdge {
  look: FogLook;
  /** What lies beyond the cells: fog for players, nothing for DM roles, whose map ends there */
  beyond: 'fog' | 'nothing';
  /** The first cell counted from the common start */
  start: { column: number; row: number };
}

export function fogShape({ columns: across, rows: down, open }: FogCells, { look, beyond, start }: FogEdge): FogShape {
  const [columns, rows] = [across + 2 * RIM_CELLS, down + 2 * RIM_CELLS];
  const outside = beyond === 'nothing' ? 1 : 0;
  const cells = new Uint8Array(columns * rows).fill(outside);
  for (let row = 0; row < down; row += 1) {
    cells.set(open.subarray(row * across, (row + 1) * across), (row + RIM_CELLS) * columns + RIM_CELLS);
    // The rim goes on as the map ends
    if (outside) [cells[(row + RIM_CELLS) * columns], cells[(row + RIM_CELLS) * columns + columns - 1]] = [open[row * across], open[(row + 1) * across - 1]];
  }
  if (outside) {
    cells.copyWithin(0, columns, 2 * columns);
    cells.copyWithin((rows - 1) * columns, (rows - 2) * columns, (rows - 1) * columns);
  }
  const inside = distances(cells, 1, columns, rows, outside);
  const hole = new Uint8ClampedArray(columns * rows);
  const spot = (index: number) => [(index % columns) + start.column, Math.floor(index / columns) + start.row] as const;
  if (look === 'clouds') {
    const width = widths(inside, columns, rows);
    inside.forEach((value, index) => {
      if (value === 0) return;
      const soft = Math.min(SOFT_MAX, Math.max(1.6, width(index % columns, Math.floor(index / columns)) * 0.7));
      if (value > soft * 1.6) {
        hole[index] = 255;
        return;
      }
      const [column, row] = spot(index);
      const drift = step(0.3, soft, value + (wave(column, row, 9) + wave(column, row, 4) * 0.6) * soft * 0.7);
      // Also where the clouds drift outwards nothing shows at the last cell, or its corners would
      hole[index] = 255 * Math.min(drift, step(0, Math.max(2, soft * 0.8), value));
    });
    return { columns, rows, hole, rim: null, shadow: null };
  }
  const covered = distances(cells, 0, columns, rows, outside);
  const [rim, shadow] = [new Uint8ClampedArray(hole.length), new Uint8ClampedArray(hole.length)];
  for (let index = 0; index < hole.length; index += 1) {
    if (inside[index] > BURNT || covered[index] > BURNT + 1) {
      hole[index] = inside[index] > 0 ? 255 : 0;
      continue;
    }
    const [column, row] = spot(index);
    // Below 0 on the parchment, above on the map
    const depth = (inside[index] > 0 ? inside[index] - 0.5 : 0.5 - covered[index]) + wave(column, row, 5) * 1.3 + wave(column, row, 2) * 0.5;
    // The last cells show less and less here too, or the edge would have their corners
    hole[index] = inside[index] > 0 ? 255 * Math.min(step(0.1, 1, depth), step(0, 2.5, inside[index])) : 0;
    rim[index] = 160 * step(-BURNT, 0.6, depth);
    shadow[index] = inside[index] > 0 ? 125 * (1 - step(0.4, SHADE, depth)) : 0;
  }
  return { columns, rows, hole, rim, shadow };
}
