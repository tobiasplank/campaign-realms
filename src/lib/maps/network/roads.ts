/**
 * Roads, paths and waterways of a map (plan 10, phases 1 and 2) and their
 * strict parser. Only the lines are stored: where they cross and which places
 * they reach follows from where they lie (`graph.ts`). So the open lines never
 * tell that a hidden one crosses them or that a hidden place stands at their
 * end, and a crossing goes when its road goes.
 *
 * They stand beside the map's other marks: open lines in the map itself, which
 * all its readers get, hidden ones in the DM part (kind 'map_secret');
 * `splitRoads` parts them, `marks.ts` stores both.
 */
import { TERRAINS, type Terrain } from '../../rules/srd521/travel';
import { isInt, isOneOf, isText, isUuid, objectWith } from '../../validate';
import type { Point } from '../grid';
import { MAP_EDGE_MAX, type MapSize } from '../tiles';

export const ROAD_LIMITS = { lines: 300, linePoints: 200, points: 2000, bridges: 100, name: 80, miles: 100_000, current: 20 } as const;

/** `road`: a good road (SRD), which raises the pace; `path`: any other way over land; `river`, `sea`: for vessels, `sea` also for lakes */
export const ROAD_KINDS = ['road', 'path', 'river', 'sea'] as const;
export type RoadKind = (typeof ROAD_KINDS)[number];
export const isWaterway = (kind: RoadKind): boolean => kind === 'river' || kind === 'sea';

export interface RoadLine {
  /** Random, without a time in it */
  id: string;
  kind: RoadKind;
  /** What the way leads through; waterways have none */
  terrain?: Terrain;
  /** From end to end, in map pixels */
  points: Point[];
  name?: string;
  /** Length the DM set, instead of the one on the map */
  miles?: number;
  /** Rivers: miles per hour the water runs, from the first point to the last */
  current?: number;
  /** Drawn on the map all the time, not only while roads are looked at: for pictures that show none */
  always?: true;
  /** Follows from the line of the drawing it comes from and tells nothing about it (drawing/traces.ts); it stays when the road gets a new id */
  source?: string;
  /** A DM changed its course, direction or kind here since it came from the drawing */
  own?: true;
  /** Only in the DM part, while the line is being shown: the id it gets in the map */
  shownAs?: string;
}

/** Two lines that cut each other here without meeting: a bridge or a tunnel */
export interface RoadBridge extends Point {
  lines: [string, string];
}

/** Lines and bridges of one row; a map without any has no such part */
export interface RoadsPart {
  lines: RoadLine[];
  bridges: RoadBridge[];
  /** Only in the map itself: it is not for travelling, so nobody sees roads or plans there; its lines stay for later */
  off?: true;
}

/** All lines of a map as DM roles see them */
export interface MapRoads {
  lines: RoadLine[];
  bridges: RoadBridge[];
  /** Lines only DM roles know */
  hidden: ReadonlySet<string>;
  off?: true;
  /** Lines shown since the map was read: old id to new one */
  shown?: ReadonlyMap<string, string>;
}

export const NO_ROADS: MapRoads = { lines: [], bridges: [], hidden: new Set() };

const isAlong = (value: unknown): value is number => typeof value === 'number' && value >= 0 && value <= MAP_EDGE_MAX;
const isAmount = (value: unknown, max: number): value is number => typeof value === 'number' && value > 0 && value <= max;

/** Tenths of a pixel are finer than any hand; the stored points of all lines go through this */
export const onTenth = ({ x, y }: Point): Point => ({ x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 });

function parsePoint(value: unknown): Point | null {
  const raw = objectWith(value, ['x', 'y']);
  return raw && isAlong(raw.x) && isAlong(raw.y) ? { x: raw.x, y: raw.y } : null;
}

function parseLine(value: unknown, secret: boolean): RoadLine | null {
  const raw = objectWith(value, ['id', 'kind', 'terrain', 'points', 'name', 'miles', 'current', 'always', 'source', 'own', 'shownAs']);
  if (!raw || !isUuid(raw.id) || !isOneOf(ROAD_KINDS, raw.kind) || !Array.isArray(raw.points)) return null;
  if (!isInt(raw.points.length, 2, ROAD_LIMITS.linePoints)) return null;
  const points = raw.points.map(parsePoint).filter((point) => point !== null);
  if (points.length !== raw.points.length) return null;
  const { terrain, name, miles, current } = raw;
  if (isWaterway(raw.kind) ? terrain !== undefined : !isOneOf(TERRAINS, terrain)) return null;
  if ((name !== undefined && !isText(name, ROAD_LIMITS.name)) || (miles !== undefined && !isAmount(miles, ROAD_LIMITS.miles))) return null;
  if (current !== undefined && (raw.kind !== 'river' || !isAmount(current, ROAD_LIMITS.current))) return null;
  if ((raw.always !== undefined && raw.always !== true) || (raw.own !== undefined && raw.own !== true) || (raw.source !== undefined && !isUuid(raw.source))) return null;
  if (raw.shownAs !== undefined && !(secret && isUuid(raw.shownAs))) return null;
  return {
    id: raw.id.toLowerCase(),
    kind: raw.kind,
    ...(isOneOf(TERRAINS, terrain) ? { terrain } : {}),
    points,
    ...(name === undefined ? {} : { name: name.trim() }),
    ...(miles === undefined ? {} : { miles }),
    ...(current === undefined ? {} : { current }),
    ...(raw.always ? { always: true as const } : {}),
    ...(isUuid(raw.source) ? { source: raw.source.toLowerCase() } : {}),
    ...(raw.own ? { own: true as const } : {}),
    ...(isUuid(raw.shownAs) ? { shownAs: raw.shownAs.toLowerCase() } : {}),
  };
}

function parseBridge(value: unknown): RoadBridge | null {
  const raw = objectWith(value, ['lines', 'x', 'y']);
  if (!raw || !isAlong(raw.x) || !isAlong(raw.y) || !Array.isArray(raw.lines) || raw.lines.length !== 2) return null;
  const [a, b]: unknown[] = raw.lines;
  return isUuid(a) && isUuid(b) ? { lines: [a.toLowerCase(), b.toLowerCase()], x: raw.x, y: raw.y } : null;
}

/** The DM part takes twice as many as the map, so that hiding always finds room */
export function parseRoads(value: unknown, of: 'map' | 'secret'): RoadsPart | null {
  const rooms = of === 'secret' ? 2 : 1;
  const raw = objectWith(value, of === 'map' ? ['lines', 'bridges', 'off'] : ['lines', 'bridges']);
  if (!raw || (raw.off !== undefined && raw.off !== true) || !Array.isArray(raw.lines) || !Array.isArray(raw.bridges)) return null;
  if (raw.lines.length > ROAD_LIMITS.lines * rooms || raw.bridges.length > ROAD_LIMITS.bridges * rooms) return null;
  const lines = raw.lines.map((line) => parseLine(line, of === 'secret')).filter((line) => line !== null);
  const bridges = raw.bridges.map(parseBridge).filter((bridge) => bridge !== null);
  if (lines.length !== raw.lines.length || bridges.length !== raw.bridges.length) return null;
  if (new Set(lines.map((line) => line.id)).size !== lines.length || pointsOf(lines) > ROAD_LIMITS.points * rooms) return null;
  return { lines, bridges, ...(raw.off ? { off: true as const } : {}) };
}

const pointsOf = (lines: readonly RoadLine[]): number => lines.reduce((sum, line) => sum + line.points.length, 0);

/** True when someone adds lines past the limit; hiding and taking away are never refused */
export const tooManyRoads = (before: MapRoads, after: MapRoads): boolean =>
  (after.lines.length > ROAD_LIMITS.lines && after.lines.length > before.lines.length) ||
  (after.bridges.length > ROAD_LIMITS.bridges && after.bridges.length > before.bridges.length) ||
  (pointsOf(after.lines) > ROAD_LIMITS.points && pointsOf(after.lines) > pointsOf(before.lines));

const bridgeKey = ({ lines, x, y }: RoadBridge) => `${[...lines].sort().join(' ')} ${x} ${y}`;
/** The first list and what of the second one isn't in it yet */
function joined<T>(first: readonly T[], second: readonly T[], keyOf: (entry: T) => string): T[] {
  const there = new Set(first.map(keyOf));
  return [...first, ...second.filter((entry) => !there.has(keyOf(entry)))];
}

/** Two parts as one; of a line in both the first counts */
export const joinRoads = (first: RoadsPart | undefined, second: RoadsPart | undefined): RoadsPart => ({
  lines: joined(first?.lines ?? [], second?.lines ?? [], (line) => line.id),
  bridges: joined(first?.bridges ?? [], second?.bridges ?? [], bridgeKey),
});

/**
 * The open and the hidden part together, also after a save that ended halfway.
 * A line in both is hidden: it was being hidden. A hidden one that says under
 * which id the map holds it now was being shown, so it is gone from here. So
 * every DM role's browser reads the same and can finish the other's work.
 */
export function mergeRoads(open: RoadsPart | undefined, secret: RoadsPart | undefined): MapRoads {
  const shown = new Set(open?.lines.map((line) => line.id));
  const kept = secret?.lines.filter((line) => line.shownAs === undefined || !shown.has(line.shownAs)) ?? [];
  return { ...joinRoads({ lines: kept, bridges: secret?.bridges ?? [] }, open), hidden: new Set(kept.map((line) => line.id)), ...(open?.off ? { off: true as const } : {}) };
}

/** Keeps a line from players. It keeps its id, by which every browser finds it in the map to take it off. */
export function hideLine(roads: MapRoads, id: string): MapRoads {
  return { ...roads, lines: roads.lines.map(({ shownAs, ...line }) => (line.id === id || shownAs === undefined ? line : { ...line, shownAs })), hidden: new Set([...roads.hidden, id]) };
}

/** Shows a hidden line to players, with a new id, so that nobody can mistake it for one that is being hidden */
export function showLine(roads: MapRoads, id: string, newId: () => string): MapRoads {
  if (!roads.hidden.has(id)) return roads;
  const next = newId();
  return {
    ...roads,
    lines: roads.lines.map(({ shownAs, ...line }) => (line.id === id ? { ...line, id: next } : shownAs === undefined ? line : { ...line, shownAs })),
    bridges: roads.bridges.map((bridge) => ({ ...bridge, lines: [bridge.lines[0] === id ? next : bridge.lines[0], bridge.lines[1] === id ? next : bridge.lines[1]] })),
    hidden: new Set([...roads.hidden].filter((hidden) => hidden !== id)),
    shown: new Map([...(roads.shown ?? []), [id, next]]),
  };
}

/**
 * The two parts again. The open one holds nothing that points at a hidden
 * line and stands in the order of the random ids, so it stays the very same
 * when only hidden lines change: then the map is not written.
 */
export function splitRoads({ lines, bridges, hidden, off }: MapRoads): { open: RoadsPart; secret: RoadsPart } {
  const there = new Set(lines.flatMap((line) => (line.shownAs === undefined ? [line.id] : [line.id, line.shownAs])));
  const sorted = [...lines].sort((a, b) => (a.id < b.id ? -1 : 1));
  const kept = bridges.filter((bridge) => bridge.lines.every((id) => there.has(id))).sort((a, b) => (bridgeKey(a) < bridgeKey(b) ? -1 : 1));
  const isSecret = (bridge: RoadBridge) => bridge.lines.some((id) => hidden.has(id));
  return {
    open: { lines: sorted.filter((line) => !hidden.has(line.id)), bridges: kept.filter((bridge) => !isSecret(bridge)), ...(off ? { off } : {}) },
    secret: { lines: sorted.filter((line) => hidden.has(line.id)), bridges: kept.filter(isSecret) },
  };
}

/** Lines just shown stay in the DM part until the map holds them, and say under which id */
export const waitingRoads = (old: RoadsPart | undefined, shown: MapRoads['shown']): RoadsPart => ({
  lines: old?.lines.flatMap((line) => (shown?.has(line.id) ? [{ ...line, shownAs: shown.get(line.id) }] : [])) ?? [],
  bridges: old?.bridges.filter((bridge) => bridge.lines.some((id) => shown?.has(id))) ?? [],
});

export const hasRoads = (part: RoadsPart | undefined): part is RoadsPart => part !== undefined && (part.lines.length + part.bridges.length > 0 || part.off === true);
/** The field of a payload: missing without roads */
export const roadsField = (part: RoadsPart): { roads?: RoadsPart } => (hasRoads(part) ? { roads: part } : {});

/** The lines after a place moved on the map: ends that stood there go along */
export function moveEnds(lines: readonly RoadLine[], from: Point, to: Point): RoadLine[] {
  const start = onTenth(from);
  const end = onTenth(to);
  const stood = ({ x, y }: Point) => x === start.x && y === start.y;
  return lines.map((line) => {
    const last = line.points.length - 1;
    if (!stood(line.points[0]) && !stood(line.points[last])) return line;
    return { ...line, own: true, points: line.points.map((point, index) => ((index === 0 || index === last) && stood(point) ? end : point)) };
  });
}

/** The lines on a picture with other pixels; what lies beyond a new edge goes along the edge */
export function roadsIn(roads: MapRoads, factor: number, { width, height }: MapSize): MapRoads {
  const move = <T extends Point>(point: T): T => ({ ...point, ...onTenth({ x: Math.min(width, point.x * factor), y: Math.min(height, point.y * factor) }) });
  return { ...roads, lines: roads.lines.map((line) => ({ ...line, points: line.points.map(move) })), bridges: roads.bridges.map(move) };
}
