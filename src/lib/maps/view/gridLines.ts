/**
 * The grid over an open map (plan 09, phase 3), drawn on the canvas between
 * the picture and the names. Lines keep their width at every zoom. When cells
 * get too small, squares show every fifth and tenth line and hexagons fade,
 * because a larger hexagon doesn't lie on smaller ones.
 */
import { cellAt, cellCorners, cellHeight, type MapGrid } from '../grid';
import type { MapGridSettings } from '../map';
import type { MapSize, MapView } from '../tiles';

/** Pixels of the page between two lines, at least */
const LEAST = 12;
/** Pixels of the page of a dash with its gap, about */
const DASH = 8;
/** Pixels of the page across a hexagon: gone at the first, full at the second. Thousands of small ones would make every picture slow */
const HEX_FADE = [16, 26] as const;
/** Hexagons of one stroke: many short paths are drawn faster than a long one */
const HEX_CHUNK = 200;
const COLORS: Record<MapGridSettings['color'], string> = { light: '255 250 235', dark: '24 18 10', gold: '242 207 115' };

/** Every how many cells a line of squares is drawn; 0 for none */
export function squareStep(size: number, scale: number): number {
  return [1, 5, 10].find((step) => size * scale * step >= LEAST) ?? 0;
}

/** Dash, gap and where the first dash starts: they fill a side evenly, and every corner lies in the middle of a dash */
export function dashes(side: number, about: number): { pattern: [number, number]; offset: number } {
  const period = side / Math.max(1, Math.round(side / about));
  return { pattern: [period / 2, period / 2], offset: period / 4 };
}

/** How much of its strength a hexagon grid keeps */
export const hexStrength = (size: number, scale: number): number => Math.max(0, Math.min(1, (size * scale - HEX_FADE[0]) / (HEX_FADE[1] - HEX_FADE[0])));

/** The columns and rows of hexagons that reach into a part of the map */
export function cellsIn(grid: MapGrid, left: number, top: number, right: number, bottom: number): { a: [number, number]; b: [number, number] } {
  const corners = [[left, top], [right, top], [right, bottom], [left, bottom]].map(([x, y]) => cellAt(grid, { x, y }));
  const [as, bs] = [corners.map(({ a }) => a), corners.map(({ b }) => b)];
  return { a: [Math.min(...as) - 1, Math.max(...as) + 1], b: [Math.min(...bs) - 1, Math.max(...bs) + 1] };
}

export function drawGrid(context: CanvasRenderingContext2D, grid: MapGridSettings, size: MapSize, view: MapView, ratio: number): void {
  const scale = view.scale * ratio;
  const [left, top] = [Math.max(0, view.x), Math.max(0, view.y)];
  const [right, bottom] = [Math.min(size.width, view.x + view.width / view.scale), Math.min(size.height, view.y + view.height / view.scale)];
  if (right <= left || bottom <= top) return;
  const [x, y] = [(at: number) => (at - view.x) * scale, (at: number) => (at - view.y) * scale];
  let strength = grid.opacity / 100;
  context.save();
  context.lineWidth = Math.max(1, ratio);
  const dash = (side: number) => {
    if (!grid.dashed) return;
    const { pattern, offset } = dashes(side * scale, DASH * ratio);
    context.setLineDash(pattern);
    context.lineDashOffset = offset;
  };
  if (grid.shape === 'square') {
    const step = squareStep(grid.size, view.scale);
    if (step > 0) {
      context.strokeStyle = `rgb(${COLORS[grid.color]} / ${strength})`;
      const height = cellHeight(grid);
      const lines = (origin: number, side: number, from: number, to: number, draw: (at: number) => void) => {
        const first = origin - side / 2;
        for (let index = Math.ceil((from - first) / side / step) * step; first + index * side <= to; index += step) draw(first + index * side);
      };
      // Dashes start at a corner of the grid, so they stay where they are while the map moves
      const start = (origin: number, side: number, from: number) => (grid.dashed ? origin - side / 2 + Math.floor((from - origin) / side + 0.5) * side : from);
      const [startX, startY] = [start(grid.originX, grid.size, left), start(grid.originY, height, top)];
      context.beginPath();
      context.rect(x(left), y(top), x(right) - x(left), y(bottom) - y(top));
      context.clip();
      context.beginPath();
      lines(grid.originX, grid.size, left, right, (at) => {
        const place = Math.round(x(at)) + 0.5;
        context.moveTo(place, y(startY));
        context.lineTo(place, y(bottom));
      });
      // Solid lines are one stroke: where two of them cross, the color must not count twice
      if (grid.dashed) {
        dash(height);
        context.stroke();
        context.beginPath();
      }
      lines(grid.originY, height, top, bottom, (at) => {
        const place = Math.round(y(at)) + 0.5;
        context.moveTo(x(startX), place);
        context.lineTo(x(right), place);
      });
      dash(grid.size);
      context.stroke();
    }
  } else {
    strength *= hexStrength(grid.size, view.scale);
    if (strength > 0) {
      context.beginPath();
      context.rect(x(left), y(top), x(right) - x(left), y(bottom) - y(top));
      context.clip();
      context.strokeStyle = `rgb(${COLORS[grid.color]} / ${strength})`;
      dash(grid.size / Math.sqrt(3));
      context.beginPath();
      let cells = 0;
      const { a, b } = cellsIn(grid, left, top, right, bottom);
      for (let column = a[0]; column <= a[1]; column += 1) {
        for (let row = b[0]; row <= b[1]; row += 1) {
          const corners = cellCorners(grid, { a: column, b: row });
          if (corners.every((corner) => corner.x < left) || corners.every((corner) => corner.x > right) || corners.every((corner) => corner.y < top) || corners.every((corner) => corner.y > bottom)) continue;
          // Three sides of every cell: its neighbours draw the others
          for (const corner of corners.slice(0, 4)) context[corner === corners[0] ? 'moveTo' : 'lineTo'](x(corner.x), y(corner.y));
          cells += 1;
          if (cells % HEX_CHUNK > 0) continue;
          context.stroke();
          context.beginPath();
        }
      }
      context.stroke();
    }
  }
  context.restore();
}
