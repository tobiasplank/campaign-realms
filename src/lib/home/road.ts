/**
 * The way drawn upon the parchment of the roadmap (redesign, stage 1). All
 * points are shares of the parchment (0 to 100), so the drawing stretches with
 * it and the texts beside the points stay readable.
 */

export type Point = readonly [x: number, y: number];

/** How far a row of steps rises and falls around its line */
const WAVES = [0.4, -1.4, 0.9, -1.1, 0.7, -0.6];

/** Points of a row, evenly spread between two edges; `from` > `to` runs to the left */
export function rowPoints(count: number, y: number, from: number, to: number): Point[] {
  const step = count > 1 ? (to - from) / (count - 1) : 0;
  return Array.from({ length: count }, (_, i): Point => [round(count > 1 ? from + step * i : (from + to) / 2), round(y + (WAVES[i % WAVES.length] ?? 0))]);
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
    path += `C${round(b[0] + (c[0] - a[0]) / 6)} ${round(b[1] + (c[1] - a[1]) / 6)} ${round(c[0] - (d[0] - b[0]) / 6)} ${round(c[1] - (d[1] - b[1]) / 6)} ${c[0]} ${c[1]}`;
  }
  return path;
}

const round = (value: number) => Math.round(value * 100) / 100;

/** Where the way stands today: behind the last step that is done */
export const HERE: Point = [92.75, 20.4];

/** The done steps reach from edge to edge of this row, whatever their number */
const DONE_ROW = [7.75, 82] as const;

/** The whole way: along the done steps to the right, back along the running ones, out along the plans */
export function roadPlan(done: number, now: number, planned: number) {
  const [from, to] = DONE_ROW;
  const donePoints = rowPoints(done, 16.5, from, to);
  const nowPoints = rowPoints(now, 51, 89, 11);
  const plannedPoints = rowPoints(planned, 81, 11, 89);
  return {
    donePoints,
    /** As wide as the text of a done step may be, so that none touches its neighbor */
    doneWidth: round(Math.min(9.75, (to - from) / Math.max(1, done - 1) - 0.4)),
    nowPoints,
    plannedPoints,
    walked: smoothPath([[2.5, 19], ...donePoints, HERE]),
    ahead: smoothPath([HERE, [96.5, 29], [97, 40], [94.5, 48], ...nowPoints, [4.5, 53], [2.6, 64], [4.5, 75], ...plannedPoints, [97, 80]]),
  };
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
