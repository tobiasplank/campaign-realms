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

/** A short sign of what stands in a text */
function signOf(text: string): string {
  let [one, two] = [0xdeadbeef, 0x41c6ce57];
  for (const letter of text) {
    const code = letter.charCodeAt(0);
    one = Math.imul(one ^ code, 2654435761);
    two = Math.imul(two ^ code, 1597334677);
  }
  return (one >>> 0).toString(36) + (two >>> 0).toString(36);
}
/** Of a line's kind and way: another sign means that somebody changed the line */
const markOf = ({ line, points }: LinePart): string => signOf(JSON.stringify([line, points.map(({ x, y }) => [x, y])]));
/** Of all a DM can change on a road of the map */
const stateOf = ({ kind, points, name, terrain, miles, current, always, own }: RoadLine): string => signOf(JSON.stringify([kind, points.map(({ x, y }) => [x, y]), name ?? null, terrain ?? null, miles ?? null, current ?? null, always ?? false, own ?? false]));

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
  const lines = roads.lines.map((line) => ({ ...line, points: ways.get(line.source ?? '')?.base ?? line.points }));
  for (const line of lines) {
    const way = ways.get(line.source ?? '');
    if (!way?.base) continue;
    const others = lines.flatMap((other) => {
      const strip = ways.get(other.source ?? '');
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
  source: string;
  name: string | null;
  kind: RoadKind;
  how: 'changed' | 'gone';
  /** The road as the DM was asked about it (`stateOf`): an answer counts for no later change */
  state: string;
}
/** By what an answer finds its question again */
export const questionKey = ({ source, how, state }: RoadQuestion): string => `${how} ${source} ${state}`;
export type RoadAnswer = 'keep' | 'replace';

export interface DrawnRoads {
  roads: MapRoads;
  traces: RoadTrace[];
  /** New or changed roads, and how many of them only DM roles see in the end */
  taken: number;
  hidden: number;
  /** Lines the map has no room for */
  left: number;
  questions: RoadQuestion[];
  /** Those nobody has answered: their roads stay as they are, and the next "Done" asks */
  waiting: RoadQuestion[];
  /** Shown on the map before, hidden again because their hidden lines changed */
  hiddenAgain: Pick<RoadQuestion, 'name' | 'kind'>[];
}

export interface DrawnRoadsInput {
  settings: Pick<DrawingSettings, 'travel' | 'cell' | 'finished'>;
  parts: readonly DrawingPart[];
  sources: ReadonlyMap<string, string>;
  /** From `shownIdsOf` the traces in the settings */
  shownIds: ReadonlyMap<string, string>;
  /** Those of the map as it is now, in its pixels */
  roads: MapRoads;
  pixels: number;
  size: MapSize;
  /** What the DM chose, by `questionKey` */
  answers: ReadonlyMap<string, RoadAnswer>;
  newId: () => string;
}

const changedHere = ({ own, name, miles, current, terrain, always }: RoadLine): boolean => Boolean(own || name !== undefined || miles !== undefined || current !== undefined || always || (terrain && terrain !== USUAL_TERRAIN));

/** Which lines of a drawing its picture keeps from players */
function hiddenLines(parts: readonly DrawingPart[]): (part: string) => boolean {
  const seen = new Set(pictureParts(parts).map(({ id }) => id));
  for (const { id } of reachingIntoSecret(parts)) seen.delete(id);
  return (part) => !seen.has(part);
}

/** The roads of the map with those of the drawing */
export function withDrawnRoads({ settings, parts, sources, shownIds, roads: before, pixels, size, answers, newId }: DrawnRoadsInput): DrawnRoads {
  const on = isForTravel(settings);
  const traces = new Map((settings.finished?.roads ?? []).map((trace) => [trace.part, trace]));
  const isHidden = hiddenLines(parts);
  const { off: _off, ...rest } = before;
  let roads: MapRoads = on ? rest : { ...rest, off: true };
  const lineOf = (source: string) => roads.lines.find((line) => line.source === source);
  const replaceLine = (next: RoadLine) => {
    roads = { ...roads, lines: roads.lines.map((line) => (line.id === next.id ? next : line)) };
  };
  const taken = new Set<string>();
  let left = 0;
  const [questions, waiting]: RoadQuestion[][] = [[], []];
  const hiddenAgain: DrawnRoads['hiddenAgain'] = [];
  const ask = (line: RoadLine, source: string, how: RoadQuestion['how']): RoadAnswer | null => {
    const question: RoadQuestion = { source, name: line.name ?? null, kind: line.kind, how, state: stateOf(line) };
    const answer = answers.get(questionKey(question)) ?? null;
    questions.push(question);
    if (answer === null) waiting.push(question);
    return answer;
  };
  const drawn = roadsOf(parts).flatMap(({ part, kind }) => {
    const source = sources.get(part.id);
    return source === undefined ? [] : [{ part, kind, source }];
  });
  const ways = new Map<string, { base: Point[] | null; width: number }>();
  /** Way of the roads found again without a trace: whether they changed shows only in the end */
  const found = new Map<string, string>();

  for (const { part, kind, source } of drawn) {
    const hides = isHidden(part.id);
    const trace = traces.get(part.id);
    const mark = markOf(part);
    const points = on ? wayOnMap(part, pixels, size) : [];
    let line = lineOf(source);
    if (!line) {
      // With a trace a DM deleted it on the map
      if (trace || points.length < 2) continue;
      line = { id: newId(), kind, ...(isWaterway(kind) ? {} : { terrain: USUAL_TERRAIN }), points, source };
      const next: MapRoads = { ...roads, lines: [...roads.lines, line], hidden: hides ? new Set([...roads.hidden, line.id]) : roads.hidden };
      if (tooManyRoads(roads, next) || traces.size >= TRACES_MAX) {
        left += 1;
        continue;
      }
      roads = next;
      traces.set(part.id, { part: part.id, mark, ...(hides ? { hid: line.id } : {}) });
      ways.set(source, { base: points, width: part.width });
      taken.add(source);
      continue;
    }
    // Without a trace nobody knows how the line looked then, only what the map holds now
    const changed = on && (trace ? trace.mark !== mark : line.kind !== kind || Boolean(line.own));
    const answer = changed && line.own ? ask(line, source, 'changed') : null;
    const waits = changed && Boolean(line.own) && answer === null;
    const follows = on && points.length > 1 && (!line.own || answer === 'replace');
    if (follows) {
      const was = JSON.stringify(line.points);
      const { own: _own, terrain, current, ...others } = line;
      line = { ...others, kind, points, ...(isWaterway(kind) ? {} : { terrain: terrain ?? USUAL_TERRAIN }), ...(kind === 'river' && current !== undefined ? { current } : {}) };
      replaceLine(line);
      if (changed) taken.add(source);
      else if (!trace) found.set(source, was);
    }
    ways.set(source, { base: follows ? points : null, width: part.width });

    // The later act counts, and where nobody knows which one that was, the road is hidden
    let hid = trace?.hid;
    if (hides) {
      const byDrawing = hid === undefined || line.id === shownIds.get(part.id);
      if (!roads.hidden.has(line.id) && (byDrawing || (changed && !waits))) {
        if (!byDrawing) hiddenAgain.push({ name: line.name ?? null, kind: line.kind });
        roads = hideLine(roads, line.id);
      }
      if (roads.hidden.has(line.id)) hid = line.id;
    } else if (on && hid !== undefined) {
      // Only what the drawing itself has hidden: one a DM showed and hid on the map since then has another id
      if (hid === line.id) roads = showLine(roads, line.id, () => shownIds.get(part.id) ?? newId());
      hid = undefined;
    }
    const known = on && !waits ? mark : trace?.mark;
    if (known !== undefined && (trace || traces.size < TRACES_MAX)) traces.set(part.id, { part: part.id, mark: known, ...(hid === undefined ? {} : { hid }) });
  }

  if (on) {
    const there = new Set(drawn.map(({ source }) => source));
    const parted = new Set(drawn.map(({ part }) => part.id));
    for (const part of [...traces.keys()]) if (!parted.has(part)) traces.delete(part);
    for (const line of roads.lines) {
      if (line.source === undefined || there.has(line.source)) continue;
      const answer = changedHere(line) ? ask(line, line.source, 'gone') : 'replace';
      if (answer === null) continue;
      if (answer === 'keep') {
        // From now on a road of the map alone
        const { source: _source, own: _own, ...others } = line;
        replaceLine(others);
      } else roads = { ...roads, lines: roads.lines.filter(({ id }) => id !== line.id) };
    }
    roads = endsJoined(roads, ways, pixels);
  }
  for (const [source, was] of found) if (JSON.stringify(lineOf(source)?.points) !== was) taken.add(source);
  const hidden = [...taken].filter((source) => roads.hidden.has(lineOf(source)?.id ?? '')).length;
  return { roads, traces: [...traces.values()], taken: taken.size, hidden, left, questions, waiting, hiddenAgain };
}

/** What has to be hidden before the new picture is shown, or taken from players where the DM part can't be read */
export function hiddenFirst(settings: Pick<DrawingSettings, 'finished'>, parts: readonly DrawingPart[], sources: ReadonlyMap<string, string>, shownIds: ReadonlyMap<string, string>, roads: MapRoads): string[] {
  const isHidden = hiddenLines(parts);
  const hid = new Set((settings.finished?.roads ?? []).flatMap((trace) => (trace.hid === undefined ? [] : [trace.part])));
  return roadsOf(parts).flatMap(({ part }) => {
    const line = roads.lines.find(({ source }) => source !== undefined && source === sources.get(part.id));
    // One a DM showed on the map by hand stays
    return line && isHidden(part.id) && !roads.hidden.has(line.id) && (!hid.has(part.id) || line.id === shownIds.get(part.id)) ? [line.id] : [];
  });
}
