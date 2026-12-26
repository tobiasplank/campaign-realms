/**
 * What decay leaves of a room (plan 20261224_plan_map_drawing.md, step 4):
 * bites and gaps in its walls, stones that fell out of them and bare earth in
 * its floor. All of it comes from the position on the map and grows with the
 * decay, so nothing jumps while someone moves the slider, and the editor and
 * the finished map show the same ruin.
 */
import { outlinePoints, wallSpot, type CellPoint } from './outline';
import type { RoomPart } from './parts';
import { chance, type Blob } from './rough';
import { WALL_WIDTH } from './shapes';

export interface Ruin {
  /** Taken out of the wall */
  bites: Blob[];
  /** Corners of each stone that lies beside it */
  stones: CellPoint[][];
  /** Earth instead of the floor; the painter keeps it inside the room */
  bare: Blob[];
}

/** Cells between two looks at the wall and at the floor; wider in huge rooms */
const STEP = { wall: 0.1, floor: 0.45, wallMost: 4000, floorMost: 6000 } as const;
/** Cells beside a door where the wall stays, so the door hangs in something */
const FRAME = 0.35;
/** How far a stone falls, in cells; `REACH` of the painter is more */
const FALLS = 0.75;

/** Soft hills between 0 and 1, `size` cells wide */
function hills(x: number, y: number, size: number, seed: number): number {
  const [left, top] = [Math.floor(x / size), Math.floor(y / size)];
  const ease = (value: number) => value * value * (3 - 2 * value);
  const [across, down] = [ease(x / size - left), ease(y / size - top)];
  const row = (at: number) => chance(left, at, seed) * (1 - across) + chance(left + 1, at, seed) * across;
  return row(top) * (1 - down) + row(top + 1) * down;
}

function stone(x: number, y: number, size: number): CellPoint[] {
  const corners = 5 + Math.floor(chance(x, y, 31) * 3);
  return Array.from({ length: corners }, (_, index) => {
    const angle = ((index + 0.6 * chance(x, y, 40 + index)) * 2 * Math.PI) / corners;
    const away = size * (0.7 + 0.3 * chance(x, y, 50 + index));
    return { x: x + Math.cos(angle) * away, y: y + Math.sin(angle) * away };
  });
}

export function ruinOf({ outline, openings, decay }: Pick<RoomPart, 'outline' | 'openings' | 'decay'>): Ruin {
  const ruin: Ruin = { bites: [], stones: [], bare: [] };
  if (decay <= 0) return ruin;
  const amount = decay / 100;
  const points = outlinePoints(outline);
  const doors = openings.map(({ wall, at, width }) => ({ ...wallSpot(outline, wall, at), keeps: width / 2 + FRAME }));

  const pieces = points.map((from, index) => {
    const to = points[(index + 1) % points.length];
    return { from, to, long: Math.hypot(to.x - from.x, to.y - from.y) };
  });
  const step = Math.max(STEP.wall, pieces.reduce((sum, { long }) => sum + long, 0) / STEP.wallMost);
  let rest = 0;
  for (const { from, to, long } of pieces) {
    for (; rest < long; rest += step) {
      const [ux, uy] = [(to.x - from.x) / long, (to.y - from.y) / long];
      const [x, y] = [from.x + ux * rest, from.y + uy * rest];
      if (doors.some((door) => Math.hypot(door.x - x, door.y - y) < door.keeps)) continue;
      const gap = hills(x, y, 1.7, 3) < amount * 0.7 - 0.12;
      if (gap) ruin.bites.push({ x, y, radius: WALL_WIDTH * (0.6 + 0.35 * chance(x, y, 4)) });
      let loose = gap ? 1 : 0;
      for (const side of [1, -1]) {
        const deep = Math.min(1, (hills(x, y, 0.45, 6 + side) - (1 - 0.8 * amount)) / 0.4);
        if (gap || deep <= 0) continue;
        loose = Math.max(loose, deep);
        const radius = WALL_WIDTH * (0.12 + 0.42 * deep) * (0.75 + 0.25 * chance(x, y, 9 + side));
        ruin.bites.push({ x: x - uy * side * (WALL_WIDTH / 2), y: y + ux * side * (WALL_WIDTH / 2), radius });
      }
      if (chance(x, y, 12) < loose * (0.12 + 0.28 * amount)) {
        const size = 0.05 + 0.11 * chance(x, y, 13) ** 2;
        const side = chance(x, y, 14) < 0.5 ? -1 : 1;
        const away = side * (gap ? chance(x, y, 15) : 0.35 + 0.65 * chance(x, y, 15)) * (FALLS - size);
        ruin.stones.push(stone(x - uy * away, y + ux * away, size));
      }
    }
    rest -= long;
  }

  const [xs, ys] = [points.map((point) => point.x), points.map((point) => point.y)];
  const [left, top] = [Math.min(...xs), Math.min(...ys)];
  const [width, height] = [Math.max(...xs) - left, Math.max(...ys) - top];
  const wide = Math.max(STEP.floor, Math.sqrt((width * height) / STEP.floorMost));
  // On the lattice of the map, not of the room: growing a room moves no patch
  for (let row = Math.floor(top / wide); row * wide <= top + height; row += 1) {
    for (let column = Math.floor(left / wide); column * wide <= left + width; column += 1) {
      const [x, y] = [(column + 0.7 * chance(column, row, 21)) * wide, (row + 0.7 * chance(column, row, 22)) * wide];
      const bare = amount * 0.72 - 0.06 - hills(x, y, 2.3, 23);
      if (bare > 0) ruin.bare.push({ x, y, radius: wide * Math.min(1.1, 0.5 + 3 * bare) });
    }
  }
  return ruin;
}
