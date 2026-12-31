/**
 * The network the lines of a map form (plan 10, phase 2): lines are cut where
 * they cross, touch or share a stretch, unless a bridge stands there, and
 * where a traveller starts or stops. Never stored, always built from the
 * lines the reader has. Pure.
 */
import type { Point } from '../grid';
import type { RoadBridge, RoadLine } from './roads';

/** Map pixels: closer points are one. Drawing snaps, so this only takes up rounding */
export const JOIN = 0.5;

/** Part of a line between two nodes, in the line's direction */
export interface Edge {
  line: RoadLine;
  from: number;
  to: number;
  points: Point[];
  /** Where it begins and ends as shares of the whole line, for lengths the DM set */
  start: number;
  end: number;
}

export interface Graph {
  nodes: Point[];
  edges: Edge[];
}

interface Segment {
  line: number;
  index: number;
  a: Point;
  b: Point;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Where on a line: number of the segment plus the share of it */
interface Cut extends Point {
  at: number;
}

export interface Crossing extends Point {
  /** Indexes of the two lines */
  lines: [number, number];
  at: [number, number];
}

const near = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y) <= JOIN;
const between = (a: Point, b: Point, share: number): Point => ({ x: a.x + (b.x - a.x) * share, y: a.y + (b.y - a.y) * share });

/** Share of a segment where it comes closest to a point */
export function closestShare(a: Point, b: Point, point: Point): number {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const length = dx * dx + dy * dy;
  return length === 0 ? 0 : Math.min(1, Math.max(0, ((point.x - a.x) * dx + (point.y - a.y) * dy) / length));
}

/** Points two segments share: one where they cross or touch, two at the ends of a shared stretch */
function meet(s: Segment, t: Segment): { point: Point; on: [number, number] }[] {
  const found: { point: Point; on: [number, number] }[] = [];
  const add = (point: Point, on: [number, number]) => {
    if (!found.some((other) => near(other.point, point))) found.push({ point, on });
  };
  // Ends first, so that a line which ends on another meets it in exactly this point
  for (const share of [0, 1]) {
    const end = share === 0 ? s.a : s.b;
    const on = closestShare(t.a, t.b, end);
    if (near(end, between(t.a, t.b, on))) add(end, [share, on]);
  }
  for (const share of [0, 1]) {
    const end = share === 0 ? t.a : t.b;
    const on = closestShare(s.a, s.b, end);
    if (near(end, between(s.a, s.b, on))) add(end, [on, share]);
  }
  if (found.length > 0) return found;
  const [rx, ry, qx, qy] = [s.b.x - s.a.x, s.b.y - s.a.y, t.b.x - t.a.x, t.b.y - t.a.y];
  const cross = rx * qy - ry * qx;
  if (cross === 0) return found;
  const [wx, wy] = [t.a.x - s.a.x, t.a.y - s.a.y];
  const onS = (wx * qy - wy * qx) / cross;
  const onT = (wx * ry - wy * rx) / cross;
  if (onS >= 0 && onS <= 1 && onT >= 0 && onT <= 1) add(between(s.a, s.b, onS), [onS, onT]);
  return found;
}

function segmentsOf(lines: readonly RoadLine[]): Segment[] {
  return lines.flatMap(({ points }, line) =>
    points.slice(1).map((b, index): Segment => {
      const a = points[index];
      return { line, index, a, b, left: Math.min(a.x, b.x) - JOIN, right: Math.max(a.x, b.x) + JOIN, top: Math.min(a.y, b.y) - JOIN, bottom: Math.max(a.y, b.y) + JOIN };
    })
  );
}

/** Every point where two lines, or two parts of one line, meet; bridges are still among them */
export function crossingsOf(lines: readonly RoadLine[]): Crossing[] {
  const segments = segmentsOf(lines).sort((a, b) => a.left - b.left);
  const found = new Map<string, Crossing[]>();
  let open: Segment[] = [];
  for (const segment of segments) {
    open = open.filter((other) => other.right >= segment.left);
    for (const other of open) {
      if (other.top > segment.bottom || other.bottom < segment.top) continue;
      // Neighbours of one line always share their bend
      if (other.line === segment.line && Math.abs(other.index - segment.index) <= 1) continue;
      const [s, t] = other.line < segment.line || (other.line === segment.line && other.index < segment.index) ? [other, segment] : [segment, other];
      const key = `${s.line} ${t.line}`;
      const known = found.get(key) ?? [];
      for (const { point, on } of meet(s, t)) {
        if (!known.some((crossing) => near(crossing, point))) known.push({ ...point, lines: [s.line, t.line], at: [s.index + on[0], t.index + on[1]] });
      }
      found.set(key, known);
    }
    open.push(segment);
  }
  return [...found.values()].flat();
}

/** The crossings without those a bridge spans: of each pair of lines the one nearest to where the bridge was set, so the choice stays when a line moves */
export function withoutBridges(lines: readonly RoadLine[], crossings: readonly Crossing[], bridges: readonly RoadBridge[]): Crossing[] {
  const numbers = new Map(lines.map((line, index) => [line.id, index]));
  const spanned = new Set<Crossing>();
  for (const bridge of bridges) {
    const pair = bridge.lines.map((id) => numbers.get(id));
    const nearest = crossings
      .filter((crossing) => !spanned.has(crossing) && ((crossing.lines[0] === pair[0] && crossing.lines[1] === pair[1]) || (crossing.lines[0] === pair[1] && crossing.lines[1] === pair[0])))
      .sort((a, b) => Math.hypot(a.x - bridge.x, a.y - bridge.y) - Math.hypot(b.x - bridge.x, b.y - bridge.y))[0];
    if (nearest) spanned.add(nearest);
  }
  return crossings.filter((crossing) => !spanned.has(crossing));
}

/** The point of the network closest to a spot, for snapping and for "from here" */
export function closestOn(lines: readonly RoadLine[], spot: Point): (Point & { line: number; at: number; distance: number }) | null {
  let best: (Point & { line: number; at: number; distance: number }) | null = null;
  lines.forEach(({ points }, line) => {
    for (let index = 0; index < points.length - 1; index++) {
      const share = closestShare(points[index], points[index + 1], spot);
      const point = between(points[index], points[index + 1], share);
      const distance = Math.hypot(point.x - spot.x, point.y - spot.y);
      if (!best || distance < best.distance) best = { ...point, line, at: index + share, distance };
    }
  });
  return best;
}

/** `measure`: length of a line of points, in any unit; only shares of it are used */
export function buildGraph(lines: readonly RoadLine[], bridges: readonly RoadBridge[], stops: readonly Point[], measure: (points: readonly Point[]) => number): Graph {
  const cuts: Cut[][] = lines.map(({ points }) => [
    { ...points[0], at: 0 },
    { ...points[points.length - 1], at: points.length - 1 },
  ]);
  for (const { x, y, lines: pair, at } of withoutBridges(lines, crossingsOf(lines), bridges)) pair.forEach((line, side) => cuts[line].push({ x, y, at: at[side] }));
  for (const stop of stops) {
    lines.forEach((line, index) => {
      const on = closestOn([line], stop);
      if (on && on.distance <= JOIN) cuts[index].push({ x: stop.x, y: stop.y, at: on.at });
    });
  }

  const nodes: Point[] = [];
  const squares = new Map<string, number[]>();
  const nodeAt = (point: Point): number => {
    const [column, row] = [Math.floor(point.x), Math.floor(point.y)];
    for (let x = column - 1; x <= column + 1; x++) {
      for (let y = row - 1; y <= row + 1; y++) {
        const there = squares.get(`${x} ${y}`)?.find((node) => near(nodes[node], point));
        if (there !== undefined) return there;
      }
    }
    nodes.push({ x: point.x, y: point.y });
    const key = `${column} ${row}`;
    squares.set(key, [...(squares.get(key) ?? []), nodes.length - 1]);
    return nodes.length - 1;
  };

  const edges = lines.flatMap((line, index) => {
    const whole = measure(line.points);
    const sorted = cuts[index].sort((a, b) => a.at - b.at).map((cut) => ({ ...cut, node: nodeAt(cut) }));
    const parts: Edge[] = [];
    let walked = 0;
    let from = sorted[0];
    for (const cut of sorted.slice(1)) {
      const bends = line.points.filter((_, bend) => bend > from.at && bend < cut.at);
      const points = [nodes[from.node], ...bends.filter((bend) => !near(bend, nodes[from.node]) && !near(bend, nodes[cut.node])), nodes[cut.node]];
      if (cut.node === from.node && points.length === 2) continue;
      const length = measure(points);
      parts.push({ line, from: from.node, to: cut.node, points, start: walked, end: walked + length });
      walked += length;
      from = cut;
    }
    // Shares of the way just walked, so that the parts of a line always make up all of it
    const total = walked || whole || 1;
    return parts.map((part) => ({ ...part, start: part.start / total, end: part.end / total }));
  });
  return { nodes, edges };
}

/** Which of these spots, such as places on the map, no line reaches */
export const unreached = <T extends Point>(lines: readonly RoadLine[], spots: readonly T[]): T[] =>
  spots.filter((spot) => {
    const on = closestOn(lines, spot);
    return !on || on.distance > JOIN;
  });
