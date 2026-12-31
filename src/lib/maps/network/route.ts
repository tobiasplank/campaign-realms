/**
 * The way from place to place over the network of a map (plan 10, phase 3):
 * how fast a group is on each line, the quickest or shortest way and others
 * worth a look. Whoever asks brings the lines they know, so neither a time
 * nor "no way there" tells of a hidden one. Pure.
 */
import { paceIn, paceMilesPerHour, specialMilesPerHour, vesselMilesPerHour, type GroupPace, type Terrain, type Vessel } from '../../rules/srd521/travel';
import { straightCells, type MapGrid, type Point } from '../grid';
import type { CellScale } from '../measure';
import { meansSpeedIn, type TravelMeans } from '../travel/means';
import { buildGraph, type Edge, type Graph } from './graph';
import { isWaterway, type RoadBridge, type RoadKind, type RoadLine } from './roads';

const FEET_PER_MILE = 5280;

/** What turns the map's pixels into miles; a map without a grid or a known cell has none and gives no times */
export interface MapScale {
  grid: MapGrid;
  cell: CellScale;
}

export function milesAlong({ grid, cell }: MapScale, points: readonly Point[]): number {
  const cells = points.slice(1).reduce((sum, point, index) => sum + straightCells(grid, points[index], point), 0);
  return (cells * cell.value) / (cell.unit === 'mi' ? 1 : FEET_PER_MILE);
}

export interface TravelMode extends GroupPace {
  /** Without one, waterways are closed */
  vessel?: Vessel;
  headwind?: boolean;
  /** Means the campaign made up; the pace is then only for those who walk */
  own?: Pick<TravelMeans, 'way' | 'speed' | 'slowed'>;
  /** Speed in feet of a group that travels by magic and minds no terrain */
  special?: number;
}

/** Miles per hour on a line in its direction or against it; null where the group can't go */
export function speedOn({ kind, terrain, current }: Pick<RoadLine, 'kind' | 'terrain' | 'current'>, against: boolean, mode: TravelMode): number | null {
  if (mode.special) return specialMilesPerHour(mode.special, mode.pace);
  if (mode.own?.way === 'air') return mode.own.speed;
  if (mode.vessel === 'airship') return vesselMilesPerHour('airship');
  if (mode.own?.way === 'water' && isWaterway(kind)) {
    const speed = mode.own.speed + (current ?? 0) * (against ? -1 : 1);
    return speed > 0 ? speed : null;
  }
  if (mode.own?.way === 'land') return terrain && !isWaterway(kind) ? meansSpeedIn(mode.own, terrain, kind === 'road') : null;
  if (isWaterway(kind)) return mode.vessel ? vesselMilesPerHour(mode.vessel, { current: (current ?? 0) * (against ? -1 : 1), headwind: mode.headwind }) : null;
  return terrain ? paceMilesPerHour(paceIn(terrain, kind === 'road', mode)) : null;
}

/** A stretch of a journey on one line, or off all of them (`line` null) */
export interface RouteSection {
  line: string | null;
  kind: RoadKind | null;
  terrain: Terrain | null;
  points: Point[];
  miles: number;
  minutes: number;
}

export interface Route {
  sections: RouteSection[];
  miles: number;
  minutes: number;
}

export interface RouteWishes {
  by: 'time' | 'distance';
  avoid?: { water?: boolean; terrains?: readonly Terrain[]; lines?: readonly string[] };
}

/** A network ready to be asked, for one way of travelling */
export interface Roadmap {
  graph: Graph;
  /** Steps leaving each node */
  steps: Step[][];
}
interface Step {
  edge: Edge;
  /** Number of the edge */
  index: number;
  against: boolean;
  to: number;
  miles: number;
  minutes: number;
}

const total = (sections: RouteSection[]): Route => ({ sections, miles: sections.reduce((sum, { miles }) => sum + miles, 0), minutes: sections.reduce((sum, { minutes }) => sum + minutes, 0) });

function isAvoided({ id, kind, terrain }: RoadLine, avoid: RouteWishes['avoid']): boolean {
  return Boolean((avoid?.water && isWaterway(kind)) || (terrain && avoid?.terrains?.includes(terrain)) || avoid?.lines?.includes(id));
}

/** `stops`: points on the lines where somebody starts, ends or passes on purpose */
export function roadmapOf(lines: readonly RoadLine[], bridges: readonly RoadBridge[], stops: readonly Point[], scale: MapScale, mode: TravelMode, avoid?: RouteWishes['avoid']): Roadmap {
  const graph = buildGraph(lines.filter((line) => !isAvoided(line, avoid)), bridges, stops, (points) => milesAlong(scale, points));
  const steps: Step[][] = graph.nodes.map(() => []);
  graph.edges.forEach((edge, index) => {
    const miles = edge.line.miles === undefined ? milesAlong(scale, edge.points) : edge.line.miles * (edge.end - edge.start);
    for (const against of [false, true]) {
      const speed = speedOn(edge.line, against, mode);
      if (speed) steps[against ? edge.to : edge.from].push({ edge, index, against, to: against ? edge.from : edge.to, miles, minutes: (miles / speed) * 60 });
    }
  });
  return { graph, steps };
}

/** Steps of the best way, or null when there is none. `extra`: how much worse each edge counts */
function bestSteps({ steps }: Roadmap, from: number, to: number, by: RouteWishes['by'], extra: ReadonlyMap<number, number>): Step[] | null {
  const cost = new Map<number, number>([[from, 0]]);
  const cameBy = new Map<number, { step: Step; from: number }>();
  const done = new Set<number>();
  const queue = [{ node: from, cost: 0 }];
  while (queue.length > 0) {
    const next = takeSmallest(queue);
    if (done.has(next.node)) continue;
    if (next.node === to) break;
    done.add(next.node);
    for (const step of steps[next.node]) {
      const reached = next.cost + (by === 'time' ? step.minutes : step.miles) * (extra.get(step.index) ?? 1);
      if (done.has(step.to) || reached >= (cost.get(step.to) ?? Infinity)) continue;
      cost.set(step.to, reached);
      cameBy.set(step.to, { step, from: next.node });
      addToHeap(queue, { node: step.to, cost: reached });
    }
  }
  const way: Step[] = [];
  for (let node = to; node !== from; ) {
    const last = cameBy.get(node);
    if (!last) return null;
    way.unshift(last.step);
    node = last.from;
  }
  return way;
}

interface Waiting {
  node: number;
  cost: number;
}
function addToHeap(heap: Waiting[], entry: Waiting): void {
  let at = heap.push(entry) - 1;
  while (at > 0 && heap[(at - 1) >> 1].cost > heap[at].cost) {
    const parent = (at - 1) >> 1;
    [heap[at], heap[parent]] = [heap[parent], heap[at]];
    at = parent;
  }
}
function takeSmallest(heap: Waiting[]): Waiting {
  const [first] = heap;
  const last = heap.pop();
  if (last && heap.length > 0) {
    heap[0] = last;
    for (let at = 0; ; ) {
      const [left, right] = [2 * at + 1, 2 * at + 2];
      let least = at;
      if (left < heap.length && heap[left].cost < heap[least].cost) least = left;
      if (right < heap.length && heap[right].cost < heap[least].cost) least = right;
      if (least === at) break;
      [heap[at], heap[least]] = [heap[least], heap[at]];
      at = least;
    }
  }
  return first;
}

/** Steps on one line put together, as a traveller would tell the way */
function sectionsOf(way: readonly Step[]): RouteSection[] {
  const sections: RouteSection[] = [];
  for (const { edge, against, miles, minutes } of way) {
    const points = against ? [...edge.points].reverse() : edge.points;
    const last = sections.at(-1);
    if (last && last.line === edge.line.id) sections[sections.length - 1] = { ...last, points: [...last.points, ...points.slice(1)], miles: last.miles + miles, minutes: last.minutes + minutes };
    else sections.push({ line: edge.line.id, kind: edge.line.kind, terrain: edge.line.terrain ?? null, points, miles, minutes });
  }
  return sections;
}

/** Another way must leave the others on this share of its length and take at most so much longer */
const OTHER = { apart: 0.3, longer: 1.6, dearer: 1.5, tries: 6 } as const;

const nodeOf = ({ nodes }: Graph, point: Point): number => nodes.findIndex((node) => Math.hypot(node.x - point.x, node.y - point.y) <= 1);

/** The best way first, then up to `others` that are really different ones; empty when no way leads there */
export function findRoutes(roadmap: Roadmap, from: Point, to: Point, by: RouteWishes['by'], others = 0): Route[] {
  const [start, end] = [nodeOf(roadmap.graph, from), nodeOf(roadmap.graph, to)];
  if (start < 0 || end < 0) return [];
  const best = bestSteps(roadmap, start, end, by, new Map());
  if (!best) return [];
  const found = [best];
  const extra = new Map<number, number>();
  let last = best;
  const costOf = (way: readonly Step[]) => way.reduce((sum, step) => sum + (by === 'time' ? step.minutes : step.miles), 0);
  for (let attempt = 0; attempt < OTHER.tries && found.length <= others && best.length > 0; attempt++) {
    for (const { index } of last) extra.set(index, (extra.get(index) ?? 1) * OTHER.dearer);
    const way = bestSteps(roadmap, start, end, by, extra) ?? best;
    last = way;
    if (costOf(way) > costOf(best) * OTHER.longer) continue;
    const length = way.reduce((sum, { miles }) => sum + miles, 0);
    const isApart = found.every((other) => {
      const known = new Set(other.map(({ index }) => index));
      return way.reduce((sum, step) => sum + (known.has(step.index) ? 0 : step.miles), 0) >= length * OTHER.apart;
    });
    if (isApart) found.push(way);
  }
  return found.map((way) => total(sectionsOf(way)));
}

/** A way of one's own beside all roads */
export function ownWay(points: readonly Point[], terrain: Terrain, scale: MapScale, mode: TravelMode): Route {
  const miles = milesAlong(scale, points);
  // On foot or in the air: a boat stays on the water
  const speed = speedOn({ kind: 'path', terrain }, false, mode) ?? paceMilesPerHour(paceIn(terrain, false, mode));
  return total([{ line: null, kind: null, terrain, points: [...points], miles, minutes: (miles / speed) * 60 }]);
}

/** Legs planned one after another as one way */
export const joinRoutes = (routes: readonly Route[]): Route => total(routes.flatMap(({ sections }) => sections));
