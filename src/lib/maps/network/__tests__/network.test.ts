import { describe, expect, it } from 'vitest';
import type { Point } from '../../grid';
import { layOut, momentOf, placeOn, travelledAt } from '../../travel/schedule';
import { buildGraph, crossingsOf, unreached } from '../graph';
import { hideLine, mergeRoads, moveEnds, NO_ROADS, parseRoads, roadsIn, showLine, splitRoads, tooManyRoads, type MapRoads, type RoadLine, type RoadsPart } from '../roads';
import { findRoutes, joinRoutes, milesAlong, ownWay, roadmapOf, type MapScale, type TravelMode } from '../route';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const at = (x: number, y: number): Point => ({ x, y });
const line = (n: number, points: Point[], more: Partial<RoadLine> = {}): RoadLine => ({ id: id(n), kind: 'path', terrain: 'grassland', points, ...more });
/** One mile every ten pixels */
const SCALE: MapScale = { grid: { shape: 'square', size: 10, originX: 0, originY: 0 }, cell: { value: 1, unit: 'mi' } };
const NORMAL: TravelMode = { pace: 'normal' };
const length = (points: readonly Point[]) => milesAlong(SCALE, points);
const graph = (lines: RoadLine[], bridges: RoadsPart['bridges'] = [], stops: Point[] = []) => buildGraph(lines, bridges, stops, length);
const routes = (lines: RoadLine[], from: Point, to: Point, mode = NORMAL, others = 0, bridges: RoadsPart['bridges'] = []) => findRoutes(roadmapOf(lines, bridges, [from, to], SCALE, mode), from, to, 'time', others);

describe('graph', () => {
  it('cuts lines where they cross', () => {
    const { nodes, edges } = graph([line(1, [at(0, 50), at(100, 50)]), line(2, [at(50, 0), at(50, 100)])]);
    expect(nodes).toHaveLength(5);
    expect(edges.map(({ start, end }) => [start, end])).toEqual([[0, 0.5], [0.5, 1], [0, 0.5], [0.5, 1]]);
  });
  it('joins a line that ends on another, also a rounding beside it, but not a near miss', () => {
    const road = line(1, [at(0, 0), at(100, 33)]);
    expect(graph([road, line(2, [at(50, 16.5), at(50, 80)])]).edges).toHaveLength(3);
    expect(graph([road, line(2, [at(50, 16.8), at(50, 80)])]).edges).toHaveLength(3);
    expect(graph([road, line(2, [at(50, 19), at(50, 80)])]).edges).toHaveLength(2);
  });
  it('handles a crossing in a bend, a shared stretch and a line crossing itself', () => {
    expect(graph([line(1, [at(0, 0), at(50, 50), at(100, 0)]), line(2, [at(50, 0), at(50, 100)])]).nodes).toHaveLength(5);
    const shared = graph([line(1, [at(0, 0), at(100, 0)]), line(2, [at(30, 0), at(70, 0), at(70, 50)])]);
    expect(shared.nodes).toHaveLength(5);
    expect(shared.edges).toHaveLength(5);
    expect(crossingsOf([line(1, [at(0, 0), at(100, 0), at(100, 50), at(50, -50)])])).toHaveLength(1);
  });
  it('leaves out a bridge, also after a line moved, and only the nearest of several crossings', () => {
    const river = line(1, [at(0, 50), at(300, 50)]);
    const road = line(2, [at(50, 0), at(50, 100), at(200, 100), at(200, 0)]);
    expect(graph([river, road]).nodes).toHaveLength(6);
    const bridge = { lines: [id(2), id(1)] as [string, string], x: 60, y: 45 };
    const { nodes } = graph([river, road], [bridge]);
    expect(nodes).toHaveLength(5);
    expect(nodes).not.toContainEqual(at(50, 50));
  });
  it('cuts where someone starts and names spots no line reaches', () => {
    const road = line(1, [at(0, 0), at(100, 0)]);
    expect(graph([road], [], [at(40, 0), at(40, 30)]).edges).toHaveLength(2);
    expect(unreached([road], [at(100, 0), at(100, 9)])).toEqual([at(100, 9)]);
  });
  it('builds a large map without comparing every stretch with every other', () => {
    let looks = 0;
    const counted = (x: number, y: number): Point => ({ get x() { looks += 1; return x; }, y });
    const lines = Array.from({ length: 200 }, (_, n) => line(n, Array.from({ length: 30 }, (__, k) => (n % 2 ? counted(k * 100, n * 15) : counted(n * 15, k * 100)))));
    expect(graph(lines).nodes.length).toBeGreaterThan(9000);
    // 5800 stretches are about 17 million pairs
    expect(looks).toBeLessThan(2_000_000);
  });
});

describe('routes', () => {
  // From Bruck to Hohenfels (plan 10, section 1)
  const bruck = at(0, 0);
  const hohenfels = at(280, 0);
  const road = line(1, [bruck, at(0, 60), at(280, 60), hohenfels], { kind: 'road' });
  const forest = line(2, [bruck, hohenfels], { terrain: 'forest' });

  it('gives the times of the example', () => {
    expect(routes([road], bruck, hohenfels)[0]).toMatchObject({ miles: 40, minutes: 13 * 60 + 20 });
    expect(routes([road, forest], bruck, hohenfels)[0]).toMatchObject({ miles: 28, minutes: 9 * 60 + 20 });
  });
  it('offers another way only when it is really another', () => {
    const both = routes([road, forest], bruck, hohenfels, NORMAL, 2);
    expect(both.map(({ miles }) => Math.round(miles))).toEqual([28, 40]);
    // A small loop is no other way
    expect(routes([forest, line(3, [at(100, 0), at(110, 10), at(120, 0)])], bruck, hohenfels, NORMAL, 2)).toHaveLength(1);
  });
  it('takes the quicker road when hurrying, the shorter way when asked for', () => {
    const swamp = line(3, [bruck, hohenfels], { terrain: 'swamp' });
    const map = roadmapOf([road, swamp], [], [], SCALE, { pace: 'fast' });
    expect(findRoutes(map, bruck, hohenfels, 'time')[0].miles).toBe(40);
    expect(findRoutes(map, bruck, hohenfels, 'distance')[0].miles).toBe(28);
  });
  it('avoids what it is told to', () => {
    const map = (avoid: Parameters<typeof roadmapOf>[5]) => roadmapOf([road, forest], [], [], SCALE, NORMAL, avoid);
    expect(findRoutes(map({ terrains: ['forest'] }), bruck, hohenfels, 'time')[0].miles).toBe(40);
    expect(findRoutes(map({ lines: [id(1), id(2)] }), bruck, hohenfels, 'time')).toEqual([]);
  });
  it('needs a vessel on water and minds the current', () => {
    const river = line(1, [at(0, 0), at(90, 0)], { kind: 'river', terrain: undefined, current: 3 });
    expect(routes([river], at(0, 0), at(90, 0))).toEqual([]);
    expect(routes([river], at(0, 0), at(90, 0), { pace: 'normal', vessel: 'rowboat' })[0].minutes).toBe(120);
    expect(routes([river], at(90, 0), at(0, 0), { pace: 'normal', vessel: 'rowboat' })).toEqual([]);
  });
  it('does not turn off at a bridge', () => {
    const lines = [line(1, [at(0, 50), at(100, 50)]), line(2, [at(50, 0), at(50, 100)])];
    expect(routes(lines, at(0, 50), at(50, 100))).toHaveLength(1);
    expect(routes(lines, at(0, 50), at(50, 100), NORMAL, 0, [{ lines: [id(1), id(2)], x: 50, y: 50 }])).toEqual([]);
  });
  it('shares a length the DM set among the parts, and tells one line as one section', () => {
    const fixed = line(1, [at(0, 0), at(100, 0)], { miles: 30 });
    const [route] = routes([fixed, line(2, [at(50, -50), at(50, 50)])], at(0, 0), at(100, 0));
    expect(route.miles).toBeCloseTo(30);
    expect(route.sections).toHaveLength(1);
    expect(routes([fixed], at(0, 0), at(50, 0))[0].miles).toBeCloseTo(15);
  });
  it('goes its own way and joins legs', () => {
    const own = ownWay([at(0, 0), at(0, 30)], 'mountain', SCALE, NORMAL);
    expect(own.minutes).toBeCloseTo(80);
    expect(joinRoutes([own, ...routes([forest], bruck, hohenfels)])).toMatchObject({ miles: 31 });
  });
  it('measures feet and uneven cells', () => {
    expect(milesAlong({ grid: { ...SCALE.grid, stretch: 1.2 }, cell: { value: 5280, unit: 'ft' } }, [at(0, 0), at(0, 24)])).toBeCloseTo(2);
  });
});

describe('days on the way', () => {
  const HOUR = 60;
  it('camps after eight hours and arrives as in the example', () => {
    // Departure 8:00: camp at 16:00, arrival on day 2 at 13:20
    const days = layOut(13 * HOUR + 20);
    expect(days.map(({ from, to }) => [from, to])).toEqual([[0, 8 * HOUR], [24 * HOUR, 24 * HOUR + 5 * HOUR + 20]]);
    expect(travelledAt(days, 12 * HOUR)).toBe(8 * HOUR);
    expect(travelledAt(days, 25 * HOUR)).toBe(9 * HOUR);
  });
  it('pauses in the middle of a day', () => {
    const days = layOut(10 * HOUR, { travel: 8 * HOUR, pause: HOUR });
    expect(days.map(({ to, pauseAt }) => [to, pauseAt])).toEqual([[9 * HOUR, 4 * HOUR], [26 * HOUR, null]]);
    expect([4, 4.5, 5, 6].map((hour) => travelledAt(days, hour * HOUR) / HOUR)).toEqual([4, 4, 4, 5]);
    expect([4, 5, 9].map((hour) => momentOf(days, hour * HOUR))).toEqual([4 * HOUR, 6 * HOUR, 25 * HOUR]);
    expect(momentOf(days, 11 * HOUR)).toBeNull();
  });
  it('knows where the group is', () => {
    const route = joinRoutes([ownWay([at(0, 0), at(60, 0)], 'forest', SCALE, NORMAL), ownWay([at(60, 0), at(60, 60)], 'mountain', SCALE, NORMAL)]);
    expect(placeOn(route, 60)).toEqual({ point: at(30, 0), miles: 3, section: 0 });
    expect(placeOn(route, 120 + 80)).toMatchObject({ point: at(60, 30), section: 1 });
    expect(placeOn(route, 10_000)?.point).toEqual(at(60, 60));
  });
});

describe('stored roads', () => {
  const stored: RoadsPart = { lines: [line(1, [at(0, 0), at(5, 5)], { name: 'Old road', miles: 3, always: true, own: true, source: id(9) }), { id: id(2), kind: 'river', points: [at(0, 1), at(5, 0)], current: 3 }], bridges: [{ lines: [id(1), id(2)], x: 2, y: 2 }] };
  it('reads what it wrote and nothing else', () => {
    const raw: unknown = JSON.parse(JSON.stringify(stored));
    expect(parseRoads(raw, 'map')).toEqual(stored);
    const first = (change: object, of: 'map' | 'secret' = 'map') => parseRoads({ ...stored, lines: [{ ...stored.lines[0], ...change }] }, of);
    expect(first({})).not.toBeNull();
    for (const change of [{ secret: true }, { terrain: 'lava' }, { terrain: undefined }, { points: [at(0, 0)] }, { points: [at(-1, 0), at(1, 1)] }, { points: [at(NaN, 0), at(1, 1)] }, { kind: 'rail' }, { kind: 'sea' }, { current: 3 }, { miles: 0 }, { name: '' }, { always: false }, { own: false }, { source: 'x' }, { shownAs: 'x' }]) expect(first(change)).toBeNull();
    // Only DM roles may learn that a line was hidden before
    expect(first({ shownAs: id(7) })).toBeNull();
    expect(first({ shownAs: id(7) }, 'secret')).not.toBeNull();
    expect(parseRoads({ ...stored, hidden: 1 }, 'map')).toBeNull();
    expect(parseRoads({ ...stored, lines: [stored.lines[0], stored.lines[0]] }, 'map')).toBeNull();
    const many = Array.from({ length: 301 }, (_, n) => line(n, [at(0, 0), at(1, 1)]));
    expect(parseRoads({ lines: many, bridges: [] }, 'map')).toBeNull();
    expect(parseRoads({ lines: many, bridges: [] }, 'secret')).not.toBeNull();
    expect(tooManyRoads(NO_ROADS, { ...NO_ROADS, lines: many })).toBe(true);
    expect(tooManyRoads({ ...NO_ROADS, lines: many }, { ...NO_ROADS, lines: many, hidden: new Set([id(1)]) })).toBe(false);
  });

  const all: MapRoads = { lines: [line(3, [at(0, 50), at(100, 50)]), line(1, [at(0, 0), at(100, 0)]), line(2, [at(50, 0), at(50, 90)])], bridges: [{ lines: [id(2), id(3)], x: 50, y: 50 }], hidden: new Set([id(2)]) };
  it('never tells in the open part that something is hidden', () => {
    const { open, secret } = splitRoads(all);
    expect(JSON.stringify(open)).not.toContain(id(2));
    expect(open.bridges).toEqual([]);
    expect(open).toEqual(splitRoads({ lines: all.lines.filter((entry) => entry.id !== id(2)), bridges: [], hidden: new Set() }).open);
    expect(mergeRoads(open, secret).lines).toHaveLength(3);
    // Players build their network from this part only: no crossing, no way and no shorter time over the hidden line
    expect(graph(open.lines).nodes).toHaveLength(4);
    expect(routes(open.lines, at(0, 0), at(50, 50))).toEqual([]);
    expect(routes(mergeRoads(open, secret).lines, at(0, 0), at(50, 50))).toHaveLength(1);
  });
  it('gives a line that is shown a new id and takes its bridges along, not one that is hidden', () => {
    const shown = showLine(all, id(2), () => id(20));
    expect(shown.lines.map((entry) => entry.id)).toEqual([id(3), id(1), id(20)]);
    expect(splitRoads(shown).open.bridges[0].lines).toEqual([id(20), id(3)]);
    expect(showLine(all, id(1), () => id(20))).toBe(all);
    expect(splitRoads(hideLine(shown, id(1))).secret.lines.map((entry) => entry.id)).toEqual([id(1)]);
  });
  it('takes the ends along when a place moves, and all of it when the picture grows', () => {
    const [moved, other] = moveEnds([line(1, [at(0, 0), at(5, 5), at(9, 9)]), line(2, [at(1, 1), at(0, 0), at(2, 2)])], at(0, 0), at(3.04, 4));
    expect(moved.points[0]).toEqual(at(3, 4));
    expect(other.points[1]).toEqual(at(0, 0));
    const grown = roadsIn(all, 1.5, { width: 120, height: 500 });
    expect(grown.lines[0].points).toEqual([at(0, 75), at(120, 75)]);
    expect(grown.bridges[0]).toMatchObject(at(75, 75));
  });
});
