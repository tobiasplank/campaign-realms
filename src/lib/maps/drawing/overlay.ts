/**
 * What lies over a drawing in the editor and never in the finished map (plan
 * 20261224_plan_map_drawing.md, step 6): the grid, the frame around what is
 * picked or being drawn, the size of the brush. Lines keep their width at
 * every zoom and have a dark rim, so they are seen on every ground.
 */
import { cellAt, cellCorners, type GridShape } from '../grid';
import type { Draft } from './hand';
import { gridLines } from './measures';
import { outlinePoints, wallSpot, type CellPoint, type Outline } from './outline';
import type { DrawingPart, RoomOpening } from './parts';
import { cornersOf, gripsOf, isThing, type Picked } from './shapes';

export interface OverlayView {
  /** Upper left corner in cells, pixels of the canvas for one cell and for one of the page */
  x: number;
  y: number;
  scale: number;
  ratio: number;
}

export interface OverlayScene {
  width: number;
  height: number;
  grid: GridShape | null;
  parts: readonly DrawingPart[];
  picked: Picked | null;
  draft: Draft;
  /** Where the keyboard draws */
  cursor: CellPoint | null;
}

const GOLD = 'rgb(242 207 115)';
const DARK = 'rgb(20 16 10 / 0.85)';
const PALE = 'rgb(247 240 220)';
const GRID = 'rgb(255 250 235 / 0.2)';
/** Below this many pixels of the page only every fifth line is drawn */
const GRID_LEAST = 9;
const DASH = [7, 5];

export function paintOverlay(context: CanvasRenderingContext2D, { width, height, grid: shape, parts, picked, draft, cursor }: OverlayScene, { x, y, scale, ratio }: OverlayView): void {
  const at = (point: CellPoint): [number, number] => [(point.x - x) * scale, (point.y - y) * scale];
  const line = (color: string, thick: number, dash: readonly number[] = []) => {
    context.lineWidth = (thick + 2.5) * ratio;
    context.strokeStyle = DARK;
    context.setLineDash(dash.map((length) => length * ratio));
    context.stroke();
    context.lineWidth = thick * ratio;
    context.strokeStyle = color;
    context.stroke();
  };
  const along = (points: readonly CellPoint[], closed: boolean) => {
    context.beginPath();
    for (const point of points) context.lineTo(...at(point));
    if (closed) context.closePath();
  };
  /** The edge of a part, or its way */
  const frame = (part: DrawingPart) => {
    if (isThing(part)) along(cornersOf(part), true);
    else if ('outline' in part) along(outlinePoints(part.outline), true);
    else along('points' in part ? part.points : [], false);
  };
  const dot = (point: CellPoint, size: number) => {
    context.beginPath();
    context.arc(...at(point), size * ratio, 0, 2 * Math.PI);
  };
  const inWall = (outline: Outline, { wall, at: along_, width: wide }: RoomOpening, color: string, dash?: readonly number[]) => {
    const spot = wallSpot(outline, wall, along_);
    context.save();
    context.translate(...at(spot));
    context.rotate((spot.turn * Math.PI) / 180);
    context.beginPath();
    context.rect((-wide / 2) * scale, -0.22 * scale, wide * scale, 0.44 * scale);
    context.restore();
    line(color, 2, dash);
  };

  context.save();
  context.lineJoin = 'round';
  const step = scale / ratio < GRID_LEAST ? 5 : 1;
  const [right, bottom] = [Math.min(width, x + context.canvas.width / scale), Math.min(height, y + context.canvas.height / scale)];
  const [left, top] = [Math.max(0, x), Math.max(0, y)];
  context.beginPath();
  if (shape === 'square') for (let column = Math.ceil(left / step) * step; column <= right; column += step) {
    const place = Math.round((column - x) * scale) + 0.5;
    context.moveTo(place, (top - y) * scale);
    context.lineTo(place, (bottom - y) * scale);
  }
  if (shape === 'square') for (let row = Math.ceil(top / step) * step; row <= bottom; row += step) {
    const place = Math.round((row - y) * scale) + 0.5;
    context.moveTo((left - x) * scale, place);
    context.lineTo((right - x) * scale, place);
  }
  if (shape !== null && shape !== 'square' && step === 1) {
    const grid = gridLines(shape);
    const [first, last] = [cellAt(grid, { x: left, y: bottom }), cellAt(grid, { x: right, y: top })];
    const [start, end] = [cellAt(grid, { x: left, y: top }), cellAt(grid, { x: right, y: bottom })];
    context.save();
    context.rect((left - x) * scale, (top - y) * scale, (right - left) * scale, (bottom - top) * scale);
    context.clip();
    context.beginPath();
    // Three sides of every cell: its neighbours draw the others
    for (let a = Math.min(first.a, start.a) - 1; a <= Math.max(last.a, end.a) + 1; a += 1) {
      for (let b = Math.min(last.b, start.b) - 1; b <= Math.max(first.b, end.b) + 1; b += 1) {
        for (const [index, corner] of cellCorners(grid, { a, b }).slice(0, 4).entries()) {
          if (index === 0) context.moveTo(...at(corner));
          else context.lineTo(...at(corner));
        }
      }
    }
  }
  context.lineWidth = Math.max(1, Math.round(ratio * 0.75));
  context.strokeStyle = GRID;
  context.stroke();
  if (shape !== null && shape !== 'square' && step === 1) context.restore();

  const shown = parts.map((part) => draft.parts.find(({ id }) => id === part.id) ?? part);
  for (const part of shown) {
    if (part.secret) {
      frame(part);
      line(PALE, 1.5, DASH);
    }
    if (part.kind === 'room') for (const opening of part.openings) if (opening.secret) inWall(part.outline, opening, PALE, [3, 3]);
  }
  const chosen = picked && shown.find(({ id }) => id === picked.id);
  if (chosen) {
    const opening = chosen.kind === 'room' ? chosen.openings.find(({ id }) => id === picked.opening) : undefined;
    if (chosen.kind === 'room' && opening) inWall(chosen.outline, opening, GOLD);
    else if (chosen.kind === 'place') {
      dot(chosen, 4);
      line(GOLD, 2);
    } else {
      frame(chosen);
      line(GOLD, 2.5, chosen.locked ? DASH : []);
    }
    for (const grip of opening ? [] : gripsOf(chosen, ratio / scale)) {
      if ('turns' in grip && isThing(chosen)) {
        const [left, right] = cornersOf(chosen);
        along([{ x: (left.x + right.x) / 2, y: (left.y + right.y) / 2 }, grip], false);
        line(GOLD, 1.75);
      }
      dot(grip, 5);
      line(PALE, 1.5);
      context.fillStyle = GOLD;
      context.fill();
    }
  }
  if (draft.outline && !chosen) {
    along(outlinePoints(draft.outline), true);
    line(GOLD, 2.5);
  }
  if (draft.way.length > 0) {
    along(draft.way, false);
    line(GOLD, 2.5);
    if (draft.way.length < 40) {
      for (const point of draft.way) {
        dot(point, 4);
        line(GOLD, 2);
        context.fillStyle = DARK;
        context.fill();
      }
    }
  }
  if (draft.opening) inWall(draft.opening.outline, draft.opening.opening, GOLD);
  if (draft.ring) {
    dot(draft.ring, (draft.ring.width / 2) * (scale / ratio));
    line(GOLD, 1.75);
  }
  if (cursor) {
    const [cx, cy] = at(cursor);
    context.beginPath();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      context.moveTo(cx + dx * 5 * ratio, cy + dy * 5 * ratio);
      context.lineTo(cx + dx * 15 * ratio, cy + dy * 15 * ratio);
    }
    line(GOLD, 2);
  }
  context.restore();
}
