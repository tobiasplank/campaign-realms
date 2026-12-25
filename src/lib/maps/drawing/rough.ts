/**
 * Natural edges of brush strokes, roads and paths (plan
 * 20261224_plan_map_drawing.md, step 4): a stroke is a row of circles with
 * small lumps along its sides. The lumps come from the position on the map,
 * so a stroke looks the same at every zoom, on every device and in the
 * finished map. Nothing reaches past the radius: what is hidden or rubbed out
 * is reckoned with it (visible.ts, rub.ts).
 */
import type { CellPoint } from './outline';

export interface Blob extends CellPoint {
  radius: number;
}

/** From 0 to 1, always the same for the same place and number */
export function chance(x: number, y: number, seed: number): number {
  let value = Math.imul(Math.round(x * 997), 374761393) + Math.imul(Math.round(y * 991), 668265263) + Math.imul(seed, 1442695041);
  value = Math.imul(value ^ (value >>> 13), 1274126177);
  return ((value ^ (value >>> 16)) >>> 0) / 4294967296;
}

const BODY = 0.84;
/** Way between two circles, as a share of the radius */
const STEP = 0.3;
const BLOBS_MAX = 6000;
const LUMP = { least: 0.1, more: 0.22 } as const;

export function roughBlobs(points: readonly CellPoint[], radius: number): Blob[] {
  const length = points.slice(1).reduce((sum, { x, y }, index) => sum + Math.hypot(x - points[index].x, y - points[index].y), 0);
  const step = Math.max(radius * STEP, (length * 3) / BLOBS_MAX);
  const blobs: Blob[] = [];
  const lump = (x: number, y: number, angle: number, seed: number) => {
    const size = radius * (LUMP.least + LUMP.more * chance(x, y, seed));
    const away = radius - size;
    blobs.push({ x: x + Math.cos(angle) * away, y: y + Math.sin(angle) * away, radius: size });
  };
  const around = ({ x, y }: CellPoint) => {
    blobs.push({ x, y, radius: radius * BODY });
    for (let turn = 0; turn < 16; turn += 1) lump(x, y, ((turn + chance(x, y, turn)) * Math.PI) / 8, turn + 20);
  };
  around(points[0]);
  let rest = step;
  for (const [index, to] of points.slice(1).entries()) {
    const from = points[index];
    const piece = Math.hypot(to.x - from.x, to.y - from.y);
    const angle = Math.atan2(to.y - from.y, to.x - from.x);
    for (; rest <= piece; rest += step) {
      const [x, y] = [from.x + ((to.x - from.x) * rest) / piece, from.y + ((to.y - from.y) * rest) / piece];
      blobs.push({ x, y, radius: radius * BODY });
      for (const [side, seed] of [[1, 1], [-1, 2]] as const) lump(x, y, angle + side * (Math.PI / 2 + (chance(x, y, seed + 2) - 0.5) * 0.6), seed);
    }
    rest -= piece;
  }
  if (points.length > 1) around(points[points.length - 1]);
  return blobs;
}

/** Cells between two circles of water, and how much narrower it gets in places */
const WATER = { step: 0.12, narrower: 0.3 } as const;

/** The way of a river or the shore of a lake: its width swells and shrinks softly, also by the position on the map */
export function waterBlobs(points: readonly CellPoint[], radius: number): Blob[] {
  const length = points.slice(1).reduce((sum, { x, y }, index) => sum + Math.hypot(x - points[index].x, y - points[index].y), 0);
  const step = Math.max(radius * WATER.step, 0.05, length / BLOBS_MAX);
  const at = (x: number, y: number): Blob => {
    const wave = (Math.sin(1.7 * x + 0.9 * y) + Math.sin(2.3 * y - 1.1 * x + 2) + Math.sin(0.7 * x - 3.1 * y + 4)) / 3;
    return { x, y, radius: radius * (1 - WATER.narrower * (0.5 - wave / 2)) };
  };
  const blobs = [at(points[0].x, points[0].y)];
  for (const [index, to] of points.slice(1).entries()) {
    const from = points[index];
    const count = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / step));
    for (let piece = 1; piece <= count; piece += 1) blobs.push(at(from.x + ((to.x - from.x) * piece) / count, from.y + ((to.y - from.y) * piece) / count));
  }
  return blobs;
}
