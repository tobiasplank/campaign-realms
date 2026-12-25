/**
 * The grid over an open map (plan 09, phase 3), drawn on the canvas between
 * the picture and the names. Lines keep their width at every zoom. When cells
 * get too small, squares show every fifth and tenth line and hexagons fade,
 * because a larger hexagon doesn't lie on smaller ones.
 */
import { cellAt, cellCorners, type MapGrid } from '../grid';
import type { MapGridSettings } from '../map';
import type { MapSize, MapView } from '../tiles';

/** Pixels of the page between two lines, at least */
const LEAST = 12;
/** Hexagons are gone at this size and full at `LEAST` */
const GONE = 6;
const COLORS: Record<MapGridSettings['color'], string> = { light: '255 250 235', dark: '24 18 10', gold: '242 207 115' };

/** Every how many cells a line of squares is drawn; 0 for none */
export function squareStep(size: number, scale: number): number {
  return [1, 5, 10].find((step) => size * scale * step >= LEAST) ?? 0;
}

/** How much of its strength a hexagon grid keeps */
export const hexStrength = (size: number, scale: number): number => Math.max(0, Math.min(1, (size * scale - GONE) / (LEAST - GONE)));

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
  context.beginPath();
  if (grid.shape === 'square') {
    const step = squareStep(grid.size, view.scale);
    if (step > 0) {
      const lines = (origin: number, from: number, to: number, draw: (at: number) => void) => {
        const first = origin - grid.size / 2;
        for (let index = Math.ceil((from - first) / grid.size / step) * step; first + index * grid.size <= to; index += step) draw(first + index * grid.size);
      };
      lines(grid.originX, left, right, (at) => {
        const place = Math.round(x(at)) + 0.5;
        context.moveTo(place, y(top));
        context.lineTo(place, y(bottom));
      });
      lines(grid.originY, top, bottom, (at) => {
        const place = Math.round(y(at)) + 0.5;
        context.moveTo(x(left), place);
        context.lineTo(x(right), place);
      });
    }
  } else {
    strength *= hexStrength(grid.size, view.scale);
    if (strength > 0) {
      context.rect(x(left), y(top), x(right) - x(left), y(bottom) - y(top));
      context.clip();
      context.beginPath();
      const { a, b } = cellsIn(grid, left, top, right, bottom);
      for (let column = a[0]; column <= a[1]; column += 1) {
        for (let row = b[0]; row <= b[1]; row += 1) {
          const corners = cellCorners(grid, { a: column, b: row });
          if (corners.every((corner) => corner.x < left) || corners.every((corner) => corner.x > right) || corners.every((corner) => corner.y < top) || corners.every((corner) => corner.y > bottom)) continue;
          // Three sides of every cell: its neighbours draw the others
          for (const corner of corners.slice(0, 4)) context[corner === corners[0] ? 'moveTo' : 'lineTo'](x(corner.x), y(corner.y));
        }
      }
    }
  }
  context.lineWidth = Math.max(1, ratio);
  context.strokeStyle = `rgb(${COLORS[grid.color]} / ${strength})`;
  if (strength > 0) context.stroke();
  context.restore();
}
