/**
 * Roads, paths and rivers of a drawing as travel roads of its finished map
 * (plan 10, "Für Reisen nutzen"): "Done" brings them over without asking for
 * each line. Name, terrain and a set length belong to the map and stay; what
 * a DM changed there is named once before "Done" and kept unless they say
 * otherwise. What players must not see in the drawing becomes a road for DM
 * roles only. Pure.
 */
import type { Point } from '../grid';
import type { MapSize } from '../tiles';
import { closestOn, JOIN } from '../network/graph';
import { hideLine, isWaterway, onTenth, ROAD_LIMITS, showLine, tooManyRoads, type MapRoads, type RoadKind, type RoadLine } from '../network/roads';
import type { DrawingPart, LinePart } from './parts';
import type { DrawingSettings } from './settings';
import { TRACES_MAX, type RoadTrace } from './traces';
import { pictureParts, reachingIntoSecret } from './visible';

/** Towns, houses and dungeons are counted in feet: nobody plans a journey there unless a DM says so */
export const isForTravel = ({ travel, cell }: Pick<DrawingSettings, 'travel' | 'cell'>): boolean => travel ?? cell?.unit === 'mi';

const KIND: Partial<Record<LinePart['line'], RoadKind>> = { road: 'road', path: 'path', river: 'river' };
/** The terrain nobody was asked for: it slows no pace */
export const USUAL_TERRAIN = 'grassland';

/** A short sign of a line's kind and way: another one means that somebody changed the line */
function markOf({ line, points }: LinePart): string {
  let [one, two] = [0xdeadbeef, 0x41c6ce57];
  for (const letter of JSON.stringify([line, points.map(({ x, y }) => [x, y])])) {
    const code = letter.charCodeAt(0);
    one = Math.imul(one ^ code, 2654435761);
    two = Math.imul(two ^ code, 1597334677);
  }
  return (one >>> 0).toString(36) + (two >>> 0).toString(36);
}

const between = (from: Point, to: Point, at: number): Point => ({ x: from.x + (to.x - from.x) * at, y: from.y + (to.y - from.y) * at });
const lengthOf = (way: readonly Point[]): number => way.slice(1).reduce((sum, { x, y }, index) => sum + Math.hypot(x - way[index].x, y - way[index].y), 0);

/** The longest stretch of a way that lies on the map */
function within(way: readonly Point[], { width, height }: MapSize): Point[] {
  const pieces: Point[][] = [];
  let piece: Point[] = [];
  const end = () => {
    if (piece.length > 1) pieces.push(piece);
    piece = [];
  };
  for (const [index, to] of way.slice(1).entries()) {
    const from = way[index];
    let [enter, leave] = [0, 1];
    for (const [step, room] of [[from.x - to.x, from.x], [to.x - from.x, width - from.x], [from.y - to.y, from.y], [to.y - from.y, height - from.y]]) {
      if (step === 0) leave = room < 0 ? -1 : leave;
      else if (step < 0) enter = Math.max(enter, room / step);
      else leave = Math.min(leave, room / step);
    }
    if (enter > leave) {
      end();
      continue;
    }
    if (enter > 0) end();
    if (piece.length === 0) piece.push(between(from, to, enter));
    if (leave > enter) piece.push(between(from, to, leave));
    if (leave < 1) end();
  }
  end();
  return pieces.sort((a, b) => lengthOf(b) - lengthOf(a))[0] ?? [];
}

const besides = (point: Point, from: Point, to: Point): number => {
  const [x, y] = [to.x - from.x, to.y - from.y];
  const square = x * x + y * y;
  const at = square === 0 ? 0 : Math.min(1, Math.max(0, ((point.x - from.x) * x + (point.y - from.y) * y) / square));
  return Math.hypot(point.x - from.x - x * at, point.y - from.y - y * at);
};
/** The way without points that move it by less than `reach` */
function thinned(way: readonly Point[], reach: number): Point[] {
  const kept = new Set([0, way.length - 1]);
  const open = [[0, way.length - 1]];
  for (let next = open.pop(); next; next = open.pop()) {
    const [first, last] = next;
    let [most, at] = [reach, -1];
    for (let index = first + 1; index < last; index += 1) {
      const away = besides(way[index], way[first], way[last]);
      if (away > most) [most, at] = [away, index];
    }
    if (at < 0) continue;
    kept.add(at);
    open.push([first, at], [at, last]);
  }
  return way.filter((_, index) => kept.has(index));
}

/** The way of a drawn line on the finished map, with as many points as a road may have; empty when it lies beside the map */
function wayOnMap(part: LinePart, pixels: number, size: MapSize): Point[] {
  const way = within(part.points.map(({ x, y }) => ({ x: x * pixels, y: y * pixels })), size);
  let reach = pixels * 0.05;
  let thin = thinned(way, reach);
  while (thin.length > ROAD_LIMITS.linePoints) thin = thinned(way, (reach *= 2));
  return thin.map(onTenth);
}

/** Beside the painted strips themselves, in cells: a hand rarely ends a path right on the road */
const GAP = 0.5;

/** A line that ends on or right beside another one leads onto it, as the picture shows. Only hidden lines reach hidden ones: a line that ends in nothing would tell players where they are. */
function endsJoined(roads: MapRoads, ways: ReadonlyMap<string, { base: Point[] | null; width: number }>, pixels: number): MapRoads {
  const lines = roads.lines.map((line) => ({ ...line, points: ways.get(line.id)?.base ?? line.points }));
  for (const line of lines) {
    const way = ways.get(line.id);
    if (!way?.base) continue;
    const others = lines.flatMap((other) => {
      const strip = ways.get(other.id);
      return strip && other !== line && (roads.hidden.has(line.id) || !roads.hidden.has(other.id)) ? [{ other, reach: ((way.width + strip.width) / 2 + GAP) * pixels }] : [];
    });
    for (const start of [true, false]) {
      const end = start ? line.points[0] : line.points[line.points.length - 1];
      const near = others.flatMap(({ other, reach }) => {
        const on = closestOn([other], end);
        return on && on.distance <= reach ? [on] : [];
      });
      if (near.length === 0 || near.some(({ distance }) => distance <= JOIN) || line.points.length >= ROAD_LIMITS.linePoints) continue;
      const { x, y } = near.reduce((a, b) => (b.distance < a.distance ? b : a));
      const on = onTenth({ x, y });
      line.points = start ? [on, ...line.points] : [...line.points, on];
    }
  }
  const next = { ...roads, lines };
  return tooManyRoads(roads, next) ? roads : next;
}

const roadsOf = (parts: readonly DrawingPart[]) => parts.flatMap((part) => (part.kind === 'line' && KIND[part.line] ? [{ part, kind: KIND[part.line] ?? 'path' }] : []));

/** A road a DM changed on the map while the drawing changed or lost its line */
export interface RoadQuestion {
  id: string;
  name: string | null;
  kind: RoadKind;
  how: 'changed' | 'gone';
}

export interface DrawnRoads {
  roads: MapRoads;
  traces: RoadTrace[];
  /** New or changed roads, and how many of them only DM roles see */
  taken: number;
  hidden: number;
  /** Lines the map has no room for */
  left: number;
  questions: RoadQuestion[];
}

export interface DrawnRoadsInput {
  settings: Pick<DrawingSettings, 'travel' | 'cell' | 'finished'>;
  parts: readonly DrawingPart[];
  /** Those of the map as it is now, in its pixels */
  roads: MapRoads;
  pixels: number;
  size: MapSize;
  /** What a DM changed on the map gives way to the drawing */
  replace: boolean;
  newId: () => string;
}

const changedHere = ({ own, name, miles, current, terrain, always }: RoadLine): boolean => Boolean(own || name !== undefined || miles !== undefined || current !== undefined || always || (terrain && terrain !== USUAL_TERRAIN));

/** The roads of the map with those of the drawing */
export function withDrawnRoads({ settings, parts, roads: before, pixels, size, replace, newId }: DrawnRoadsInput): DrawnRoads {
  const on = isForTravel(settings);
  const traces = new Map((settings.finished?.roads ?? []).map((trace) => [trace.part, trace]));
  const seen = new Set(pictureParts(parts).map(({ id }) => id));
  for (const { id } of reachingIntoSecret(parts)) seen.delete(id);
  const { off: _off, ...rest } = before;
  let roads: MapRoads = on ? rest : { ...rest, off: true };
  const result = { taken: 0, hidden: 0, left: 0, questions: [] as RoadQuestion[] };
  const replaceLine = (next: RoadLine) => {
    roads = { ...roads, lines: roads.lines.map((line) => (line.id === next.id ? next : line)) };
  };
  const drawn = roadsOf(parts);

  for (const { part, kind } of drawn) {
    const hides = !seen.has(part.id);
    const trace = traces.get(part.id);
    const mark = markOf(part);
    if (!trace) {
      const points = on ? wayOnMap(part, pixels, size) : [];
      if (points.length < 2) continue;
      const line: RoadLine = { id: newId(), kind, ...(isWaterway(kind) ? {} : { terrain: USUAL_TERRAIN }), points, source: newId() };
      const next: MapRoads = { ...roads, lines: [...roads.lines, line], hidden: hides ? new Set([...roads.hidden, line.id]) : roads.hidden };
      if (tooManyRoads(roads, next) || traces.size >= TRACES_MAX) {
        result.left += 1;
        continue;
      }
      roads = next;
      traces.set(part.id, { part: part.id, source: line.source ?? '', mark, ...(hides ? { hid: true as const } : {}) });
      result.taken += 1;
      if (hides) result.hidden += 1;
      continue;
    }
    const line = roads.lines.find(({ source }) => source === trace.source);
    // A DM deleted it on the map
    if (!line) continue;
    let known = trace;
    if (on && trace.mark !== mark) {
      const points = wayOnMap(part, pixels, size);
      if (line.own) result.questions.push({ id: line.id, name: line.name ?? null, kind: line.kind, how: 'changed' });
      if (points.length > 1 && (!line.own || replace)) {
        const { own: _own, terrain, current, ...others } = line;
        replaceLine({ ...others, kind, points, ...(isWaterway(kind) ? {} : { terrain: terrain ?? USUAL_TERRAIN }), ...(kind === 'river' && current !== undefined ? { current } : {}) });
        result.taken += 1;
        if (hides || roads.hidden.has(line.id)) result.hidden += 1;
      }
      known = { ...known, mark };
    }
    // The later act counts: hidden in the drawing after a DM showed it on the map, it is hidden again, on every map
    if (hides && !trace.hid) {
      if (!roads.hidden.has(line.id)) roads = hideLine(roads, line.id);
      known = { ...known, hid: true };
    } else if (on && !hides && trace.hid) {
      roads = showLine(roads, line.id, newId);
      const { hid: _hid, ...open } = known;
      known = open;
    }
    traces.set(part.id, known);
  }

  if (on) {
    const there = new Set(drawn.map(({ part }) => part.id));
    for (const trace of [...traces.values()].filter(({ part }) => !there.has(part))) {
      traces.delete(trace.part);
      const line = roads.lines.find(({ source }) => source === trace.source);
      if (!line) continue;
      const asks = changedHere(line);
      if (asks) result.questions.push({ id: line.id, name: line.name ?? null, kind: line.kind, how: 'gone' });
      if (asks && !replace) {
        // From now on a road of the map alone
        const { source: _source, own: _own, ...others } = line;
        replaceLine(others);
      } else roads = { ...roads, lines: roads.lines.filter(({ id }) => id !== line.id) };
    }
  }
  if (on) {
    const ways = new Map<string, { base: Point[] | null; width: number }>();
    for (const { part } of drawn) {
      const source = traces.get(part.id)?.source;
      const line = source === undefined ? undefined : roads.lines.find((road) => road.source === source);
      if (!line) continue;
      const base = line.own ? [] : wayOnMap(part, pixels, size);
      ways.set(line.id, { base: base.length > 1 ? base : null, width: part.width });
    }
    roads = endsJoined(roads, ways, pixels);
  }
  return { roads, traces: [...traces.values()], ...result };
}

/** What has to be hidden before the new picture is shown, or taken from players where the DM part can't be read; null when nothing has */
export function hiddenFirst(settings: Pick<DrawingSettings, 'finished'>, parts: readonly DrawingPart[], roads: MapRoads): string[] {
  const seen = new Set(pictureParts(parts).map(({ id }) => id));
  for (const { id } of reachingIntoSecret(parts)) seen.delete(id);
  const there = new Set(parts.map(({ id }) => id));
  const sources = new Set((settings.finished?.roads ?? []).flatMap((trace) => (!trace.hid && there.has(trace.part) && !seen.has(trace.part) ? [trace.source] : [])));
  return roads.lines.flatMap(({ id, source }) => (source && sources.has(source) && !roads.hidden.has(id) ? [id] : []));
}
