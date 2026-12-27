/**
 * What pointer and keys do with a fog tool (plan 20261225_plan_map_fog.md,
 * step 4): from the first touch to the finished shape. Pure.
 */
import type { Point } from '../grid';
import type { FogShape } from './mask';

export const FOG_TOOLS = ['brush', 'box', 'round', 'area'] as const;
export type FogTool = (typeof FOG_TOOLS)[number];

/** Pixels of the map between two points of a stroke; the cells are eight wide */
const STEP = 4;

const apart = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);

/** `radius` of the brush in pixels of the map */
export function beginShape(tool: FogTool, at: Point, radius: number): FogShape {
  if (tool === 'brush') return { kind: 'brush', points: [at], radius };
  if (tool === 'area') return { kind: 'area', points: [at] };
  return { kind: tool, from: at, to: at };
}

export function drawnOn(shape: FogShape, points: readonly Point[]): FogShape {
  if (shape.kind === 'all' || points.length === 0) return shape;
  if (shape.kind === 'box' || shape.kind === 'round') return { ...shape, to: points[points.length - 1] };
  const next = [...shape.points];
  for (const point of points) if (apart(next[next.length - 1], point) >= STEP) next.push(point);
  return { ...shape, points: next };
}

/** False for a click with a tool that has to be dragged */
export function isShape(shape: FogShape): boolean {
  if (shape.kind === 'box' || shape.kind === 'round') return Math.abs(shape.from.x - shape.to.x) > STEP && Math.abs(shape.from.y - shape.to.y) > STEP;
  return shape.kind !== 'area' || shape.points.length > 2;
}

/** What Enter does in the middle of the screen, as large as the brush */
export function shapeAt(tool: FogTool, { x, y }: Point, radius: number): FogShape {
  if (tool === 'brush') return { kind: 'brush', points: [{ x, y }], radius };
  return { kind: tool === 'box' ? 'box' : 'round', from: { x: x - radius, y: y - radius }, to: { x: x + radius, y: y + radius } };
}

/** Brush widths: in cells of the map's grid, otherwise as a share of its longer side */
const WIDTHS = { cells: [1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 30], share: [0.01, 0.02, 0.03, 0.05, 0.08, 0.12, 0.16, 0.2, 0.3, 0.4] } as const;

export interface BrushScale {
  by: keyof typeof WIDTHS;
  steps: readonly number[];
  /** Pixels of the map for 1 */
  pixels: number;
  /** Where the slider starts */
  first: number;
}

export function brushScale({ width, height }: { width: number; height: number }, cellPixels: number | null): BrushScale {
  const long = Math.max(width, height);
  if (cellPixels === null) return { by: 'share', steps: WIDTHS.share, pixels: long, first: 0.08 };
  // On a map of a whole land a brush of a few cells would be a dot
  const steps = WIDTHS.cells.filter((cells) => cells * cellPixels <= long);
  return { by: 'cells', steps: steps.length > 0 ? steps : [1], pixels: cellPixels, first: steps.find((cells) => cells * cellPixels >= long * 0.06) ?? 1 };
}
