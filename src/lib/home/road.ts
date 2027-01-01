/**
 * The way drawn upon the parchment of the roadmap (redesign, stage 1). On wide
 * screens `x` is a share of its width (0 to 100) and `y` counts in rem from its
 * top, so the drawing stretches with it and every row keeps room for its texts.
 */

export type Point = readonly [x: number, y: number];

/** How far a row of steps rises and falls around its line */
const WAVES = [0.23, -0.81, 0.52, -0.64, 0.41, -0.35];

/** Points of a row, evenly spread between two edges; `from` > `to` runs to the left */
export function rowPoints(count: number, y: number, from: number, to: number): Point[] {
  const step = count > 1 ? (to - from) / (count - 1) : 0;
  return Array.from({ length: count }, (_, i): Point => [round(count > 1 ? from + step * i : (from + to) / 2), round(y + (WAVES[i % WAVES.length] ?? 0))]);
}

/** How far the curve leans along the way from one neighbor to the other, at most `reach` */
function handle(from: Point, to: Point, reach: number): Point {
  const [x, y] = [(to[0] - from[0]) / 6, (to[1] - from[1]) / 6];
  const share = Math.min(1, reach / (Math.hypot(x, y) || 1));
  return [x * share, y * share];
}

/** A soft curve through all points (Catmull-Rom as an SVG path) */
export function smoothPath(points: readonly Point[]): string {
  const [first] = points;
  if (!first) return '';
  let path = `M${first[0]} ${first[1]}`;
  for (let i = 0; i < points.length - 1; i++) {
    const b = points[i] ?? first;
    const c = points[i + 1] ?? b;
    const a = points[i - 1] ?? b;
    const d = points[i + 2] ?? c;
    // Beside a long stretch a short one would overshoot and kink, so the handles stay within it
    const reach = Math.hypot(c[0] - b[0], c[1] - b[1]) * 0.4;
    const out = handle(a, c, reach);
    const into = handle(b, d, reach);
    path += `C${round(b[0] + out[0])} ${round(b[1] + out[1])} ${round(c[0] - into[0])} ${round(c[1] - into[1])} ${c[0]} ${c[1]}`;
  }
  return path;
}

const round = (value: number) => Math.round(value * 100) / 100;

/** So many steps stand beside each other, and so many more a press on the button shows */
export const ROW_MAX = 6;

/** How many steps are shown of each part */
export interface RoadSteps {
  done: number;
  now: number;
  planned: number;
}

/** Steps per row: the done ones are full from the newest back, the coming ones from the next on */
const rowsOf = (count: number): number[] => Array.from({ length: Math.ceil(count / ROW_MAX) }, (_, i) => Math.min(ROW_MAX, count - i * ROW_MAX));

/** From one row down to the next, around the edge where the first one ends */
const turn = (right: boolean, from: number, to: number): Point[] =>
  [[95.5, from + 1.2], [97.4, (from + to) / 2], [95.5, to - 1.8]].map(([x = 0, y = 0]): Point => [round(right ? x : 100 - x), round(y)]);

/**
 * The whole way on wide screens: row after row, to the right and back again.
 * The newest done row always runs to the right, up to where we are, so older
 * rows only push it down and never turn it around.
 */
export function roadPlan(steps: RoadSteps) {
  const doneRows = rowsOf(steps.done).reverse();
  const done: Point[] = [];
  const walked: Point[] = [];
  let y = 9.57;
  doneRows.forEach((count, i) => {
    const right = (doneRows.length - i) % 2 === 1;
    const newest = i === doneRows.length - 1;
    const points = newest ? rowPoints(count, y, 11, 80) : right ? rowPoints(count, y, 11, 89) : rowPoints(count, y, 89, 11);
    if (i === 0) walked.push([right ? 2.5 : 97.5, round(y + 1.45)]);
    done.push(...points);
    walked.push(...points);
    if (!newest) {
      walked.push(...turn(right, y, y + 13.5));
      y += 13.5;
    }
  });
  const here: Point = [92.75, round(y + 2.26)];
  const ahead: Point[] = [here];
  const heads = { now: round(y + 10.15), planned: 0 };
  let right = true;
  let from = here[1];
  const coming = (count: number, first: number) => {
    y = first;
    return rowsOf(count).flatMap((inRow, i) => {
      if (i > 0) y += 16;
      ahead.push(...turn(right, from, y));
      right = !right;
      const points = right ? rowPoints(inRow, y, 11, 89) : rowPoints(inRow, y, 89, 11);
      ahead.push(...points);
      from = y;
      return points;
    });
  };
  const now = coming(steps.now, y + 20);
  heads.planned = round(y + 6.4);
  const planned = coming(steps.planned, y + 17.4);
  ahead.push([right ? 97 : 3, round(y - 0.58)]);
  return { height: round(y + 11), heads, done, here, now, planned, walked: smoothPath([...walked, here]), ahead: smoothPath(ahead) };
}

/**
 * The way beside the list on narrow screens, in pixels: through the marks of
 * the done steps down to the seal, and from there without a break through all
 * others to the end of the parchment.
 */
export function listPlan(done: readonly Point[], here: Point, coming: readonly Point[], height: number) {
  const [first = here] = done;
  return {
    walked: smoothPath([[first[0] + 12, first[1] - 24], ...done, here]),
    ahead: smoothPath([here, ...coming, [here[0] + 3, height - 24]]),
  };
}

/**
 * The uneven edge of a sheet of parchment as a CSS polygon: `steps` cuts along
 * its width and height, each up to `depth` pixels deep. The same `seed` gives
 * the same sheet.
 */
export function deckle(seed: number, across: number, down: number, depth: number): string {
  let state = seed * 97 + 13;
  let drift = 0;
  const cut = () => {
    state = (state * 16807) % 2147483647;
    drift = drift * 0.55 + (state / 2147483647 - 0.5) * depth;
    return round(Math.max(0, Math.min(depth, depth / 2 + drift)));
  };
  const share = (i: number, steps: number) => `${round((i / steps) * 100)}%`;
  const far = (value: number) => `calc(100% - ${value}px)`;
  const points: string[] = [];
  for (let i = 0; i < across; i++) points.push(`${share(i, across)} ${cut()}px`);
  for (let i = 0; i < down; i++) points.push(`${far(cut())} ${share(i, down)}`);
  for (let i = across; i > 0; i--) points.push(`${share(i, across)} ${far(cut())}`);
  for (let i = down; i > 0; i--) points.push(`${cut()}px ${share(i, down)}`);
  return `polygon(${points.join(',')})`;
}
