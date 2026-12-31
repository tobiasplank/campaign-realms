/** Roads of a drawing on its finished map: they come over by themselves, and nothing of the DM's own or hidden is lost on the way */
import { describe, expect, it } from 'vitest';
import { crossingsOf } from '../../network/graph';
import { hideLine, NO_ROADS, parseRoads, showLine, splitRoads, type MapRoads, type RoadLine } from '../../network/roads';
import type { CellPoint } from '../outline';
import type { DrawingPart, LinePart } from '../parts';
import { hiddenFirst, isForTravel, questionKey, withDrawnRoads, type DrawnRoads, type RoadAnswer, type RoadQuestion } from '../roads';
import { parseTraces, shownIdsOf, sourcesOf, type RoadTrace } from '../traces';
import { idOf, room } from './examples';

const pixels = 10;
const size = { width: 1000, height: 640 };
const line = (number: number, points: [number, number][], change: Partial<LinePart> = {}): LinePart => ({ id: idOf(number), kind: 'line', order: 0, line: 'road', material: 'gravel@1', points: points.map(([x, y]): CellPoint => ({ x, y })), width: 1, ...change });

const sources = await sourcesOf(idOf(900), Array.from({ length: 310 }, (_, index) => line(index + 1, [])));

/** A drawing and its map, one "Done" after the other */
function drawing(cell: 'mi' | 'ft' = 'mi') {
  let next = 1000;
  const newId = () => idOf(next++);
  const state = { roads: NO_ROADS as MapRoads, traces: [] as RoadTrace[], travel: undefined as boolean | undefined };
  const settings = () => ({ travel: state.travel, cell: { value: 1, unit: cell }, finished: { pixels, digest: '', roads: state.traces } }) as const;
  /** What a DM is asked before "Done" */
  const asked = (parts: DrawingPart[]): RoadQuestion[] => withDrawnRoads({ settings: settings(), parts, sources, shownIds: new Map(), roads: state.roads, pixels, size, answers: new Map(), newId }).questions;
  /** Read before "Done", as they need the browser's hashing; without them the roads that are shown get new ids */
  let shownIds: ReadonlyMap<string, string> = new Map();
  return {
    state,
    asked,
    readTraces: async () => void (shownIds = await shownIdsOf(state.traces)),
    first: (parts: DrawingPart[]) => hiddenFirst(settings(), parts, sources, shownIds, state.roads),
    /** `seen`: the questions the DM saw, all of them unless it says otherwise */
    done(parts: DrawingPart[], answer: RoadAnswer = 'keep', seen = asked(parts)): DrawnRoads {
      const answers = new Map(seen.map((question) => [questionKey(question), answer]));
      const result = withDrawnRoads({ settings: settings(), parts, sources, shownIds, roads: state.roads, pixels, size, answers, newId });
      Object.assign(state, { roads: result.roads, traces: result.traces });
      expect(parseTraces(result.traces)).toEqual(result.traces);
      const { open, secret } = splitRoads(result.roads);
      expect(parseRoads(open, 'map')).toEqual(open);
      expect(parseRoads(secret, 'secret')).toEqual(secret);
      return result;
    },
    change: (change: Partial<RoadLine>) => void (state.roads = { ...state.roads, lines: state.roads.lines.map((road) => ({ ...road, ...change })) }),
    open: () => splitRoads(state.roads).open.lines,
    secret: () => splitRoads(state.roads).secret.lines,
    newId,
  };
}
const straight = line(1, [[10, 10], [20, 10], [30, 10]]);
const bent = line(1, [[10, 10], [20, 25], [30, 10]]);

describe('roads of a drawing', () => {
  it('come over with "Done", without what is no road', () => {
    const map = drawing();
    const result = map.done([straight, line(2, [[0, 0], [5, 5]], { line: 'river' }), line(3, [[0, 0], [5, 5]], { line: 'wall' }), line(4, [[4, 0], [5, 5]], { line: 'path' })]);
    expect(result).toMatchObject({ taken: 3, hidden: 0, left: 0, questions: [] });
    expect(map.open().map(({ kind, terrain, points }) => ({ kind, terrain, points }))).toEqual([
      { kind: 'road', terrain: 'grassland', points: [{ x: 100, y: 100 }, { x: 300, y: 100 }] },
      { kind: 'river', terrain: undefined, points: [{ x: 0, y: 0 }, { x: 50, y: 50 }] },
      { kind: 'path', terrain: 'grassland', points: [{ x: 40, y: 0 }, { x: 50, y: 50 }] },
    ]);
    // Nothing on the map says which part of the drawing it was
    expect(JSON.stringify(map.state.roads.lines)).not.toContain(idOf(1));
    const before = map.state.roads;
    expect(map.done([straight, line(2, [[0, 0], [5, 5]], { line: 'river' }), line(4, [[4, 0], [5, 5]], { line: 'path' })]).taken).toBe(0);
    expect(map.state.roads).toEqual(before);
  });

  it('end at the edge of the map and keep to the points a road may have', () => {
    const map = drawing();
    map.done([line(1, [[-20, 10], [40, 10], [40, 90]]), line(2, [[-5, -5], [-1, -9]])]);
    expect(map.open().map(({ points }) => points)).toEqual([[{ x: 0, y: 100 }, { x: 400, y: 100 }, { x: 400, y: 640 }]]);
    const wild = drawing();
    wild.done([line(1, Array.from({ length: 1000 }, (_, index) => [index / 10, index % 2 ? 10 : 30]))]);
    expect(wild.open()[0].points.length).toBeLessThanOrEqual(200);
  });

  it('lead onto the line they end beside, but never point at a hidden one', () => {
    const map = drawing();
    const path = line(2, [[20, 40], [20, 11]], { line: 'path' });
    map.done([straight, path]);
    expect(map.open()[1].points).toEqual([{ x: 200, y: 400 }, { x: 200, y: 110 }, { x: 200, y: 100 }]);
    expect(crossingsOf(map.open())).toHaveLength(1);
    const before = map.state.roads;
    expect(map.done([straight, path]).taken).toBe(0);
    expect(map.state.roads).toEqual(before);
    // The road moved away, the path ends where it was drawn
    map.done([line(1, [[10, 5], [30, 5]]), path]);
    expect(map.open()[1].points).toEqual([{ x: 200, y: 400 }, { x: 200, y: 110 }]);

    const secret = drawing();
    secret.done([{ ...straight, secret: true }, path]);
    expect(secret.open()[0].points).toHaveLength(2);
    const turned = drawing();
    turned.done([straight, { ...path, secret: true }]);
    expect(turned.secret()[0].points).toHaveLength(3);
  });

  it('follow the drawing and keep what the DM gave them', () => {
    const map = drawing();
    map.done([straight]);
    map.change({ name: 'Mill road', miles: 12, terrain: 'forest' });
    expect(map.done([bent])).toMatchObject({ taken: 1, questions: [] });
    expect(map.open()).toMatchObject([{ name: 'Mill road', miles: 12, terrain: 'forest', points: [{ x: 100, y: 100 }, { x: 200, y: 250 }, { x: 300, y: 100 }] }]);
  });

  it('ask once where a course changed on both sides, and keep the one of the map', () => {
    const own = [{ x: 1, y: 1 }, { x: 9, y: 9 }];
    const both = () => {
      const map = drawing();
      map.done([straight]);
      map.change({ own: true, points: own });
      return map;
    };
    const kept = both();
    expect(kept.done([straight]).questions).toEqual([]);
    expect(kept.done([bent])).toMatchObject({ taken: 0, questions: [{ how: 'changed' }] });
    expect(kept.open()[0].points).toEqual(own);
    expect(kept.done([bent]).questions).toEqual([]);
    const replaced = both();
    replaced.done([bent], 'replace');
    expect(replaced.open()[0]).toMatchObject({ points: [{ x: 100, y: 100 }, { x: 200, y: 250 }, { x: 300, y: 100 }] });
    expect(replaced.open()[0]).not.toHaveProperty('own');
  });

  it('go with their line, but not without a word when the DM worked on them', () => {
    const plain = drawing();
    plain.done([straight]);
    expect(plain.done([]).questions).toEqual([]);
    expect(plain.state).toMatchObject({ roads: { lines: [] }, traces: [] });

    const named = drawing();
    named.done([straight]);
    named.change({ name: 'Mill road' });
    expect(named.done([]).questions).toMatchObject([{ how: 'gone', name: 'Mill road' }]);
    expect(named.open()).toMatchObject([{ name: 'Mill road' }]);
    expect(named.open()[0]).not.toHaveProperty('source');
    expect(named.done([]).questions).toEqual([]);
  });

  it('stay away once a DM deleted them on the map', () => {
    const map = drawing();
    map.done([straight]);
    map.state.roads = NO_ROADS;
    map.done([bent]);
    expect(map.state.roads.lines).toEqual([]);
  });

  it('are for DM roles only when the drawing hides them or they lead into a hidden room', () => {
    const map = drawing();
    const cellar = room(9, { secret: true });
    const into = line(2, [[0, 6], [12, 6]]);
    const inside = line(3, [[11, 6], [13, 7]]);
    expect(map.done([line(1, [[40, 40], [50, 50]], { secret: true }), into, inside, cellar, line(4, [[60, 1], [70, 1]])])).toMatchObject({ taken: 4, hidden: 3 });
    expect(map.open()).toHaveLength(1);
    expect(map.secret()).toHaveLength(3);
  });

  it('let the later act decide who sees them', () => {
    const map = drawing();
    const secret = { ...straight, secret: true as const };
    map.done([secret]);
    // Shown on the map on purpose: another "Done" leaves it open
    map.state.roads = showLine(map.state.roads, map.state.roads.lines[0].id, map.newId);
    expect(map.done([secret])).toMatchObject({ taken: 0, hiddenAgain: [] });
    expect(map.open()).toHaveLength(1);
    // But not with a new course, and the DM hears of it
    map.change({ name: 'Smugglers’ way' });
    expect(map.done([{ ...bent, secret: true }])).toMatchObject({ taken: 1, hidden: 1, hiddenAgain: [{ name: 'Smugglers’ way', kind: 'road' }] });
    expect(map.open()).toEqual([]);
    // Shown once more, it stays
    map.state.roads = showLine(map.state.roads, map.state.roads.lines[0].id, map.newId);
    map.done([{ ...bent, secret: true }]);
    expect(map.open()).toHaveLength(1);
    // Shown in the drawing, then hidden there again
    map.done([bent]);
    expect(map.first([{ ...bent, secret: true }])).toEqual([map.open()[0].id]);
    map.done([{ ...bent, secret: true }]);
    expect([map.open(), map.secret()]).toMatchObject([[], [{ kind: 'road' }]]);
    // And shown there again: with a new id, as with every road that is shown
    const { id } = map.secret()[0];
    map.done([bent]);
    expect(map.open()).toHaveLength(1);
    expect(map.open()[0].id).not.toBe(id);
    // Hidden on the map only, it stays hidden
    map.state.roads = hideLine(map.state.roads, map.open()[0].id);
    map.done([straight]);
    expect(map.open()).toEqual([]);
  });

  it('count as hidden only when players do not see them in the end', () => {
    const map = drawing();
    expect(map.done([{ ...straight, secret: true }])).toMatchObject({ taken: 1, hidden: 1 });
    expect(map.done([bent])).toMatchObject({ taken: 1, hidden: 0, hiddenAgain: [] });
    expect(map.open()).toHaveLength(1);
  });

  it('are found again when nobody knows that they came over', () => {
    const map = drawing();
    map.done([straight]);
    map.change({ name: 'Mill road' });
    const [{ id }] = map.open();
    const forget = () => void (map.state.traces = []);
    forget();
    expect(map.done([straight])).toMatchObject({ taken: 0, questions: [] });
    forget();
    expect(map.done([bent])).toMatchObject({ taken: 1, questions: [] });
    expect(map.state.roads.lines).toMatchObject([{ id, name: 'Mill road', points: [{ x: 100, y: 100 }, { x: 200, y: 250 }, { x: 300, y: 100 }] }]);
    // Hidden in the drawing now: players lose it, before the picture and with "Done"
    forget();
    expect(map.first([{ ...bent, secret: true }])).toEqual([id]);
    map.done([{ ...bent, secret: true }]);
    expect([map.open(), map.secret()]).toMatchObject([[], [{ name: 'Mill road' }]]);
    // Nobody knows who hid it: it stays hidden
    forget();
    map.done([bent]);
    expect(map.open()).toEqual([]);
    // One the DM changed is asked about, and one whose line is gone goes
    forget();
    map.change({ own: true });
    expect(map.done([bent]).questions).toMatchObject([{ how: 'changed' }]);
    map.change({ own: undefined, name: undefined });
    forget();
    map.done([]);
    expect(map.state.roads.lines).toEqual([]);
  });

  it('follow a drawing that went back to an older state', () => {
    const map = drawing();
    map.done([straight]);
    const { traces } = map.state;
    map.done([bent, line(2, [[0, 0], [5, 5]])]);
    // Its notes are older than the map
    map.state.traces = traces;
    map.done([straight]);
    expect(map.state.roads.lines).toMatchObject([{ points: [{ x: 100, y: 100 }, { x: 300, y: 100 }] }]);
  });

  it('are hidden again although nobody noted that the drawing showed them', async () => {
    const secret = { ...straight, secret: true as const };
    const hidden = async () => {
      const map = drawing();
      map.done([secret]);
      await map.readTraces();
      return { map, old: map.state.traces, id: map.secret()[0].id };
    };
    const { map, old, id } = await hidden();
    map.done([straight]);
    const [{ id: shown }] = map.open();
    expect(shown).not.toBe(id);
    // The note is from before
    map.state.traces = old;
    expect(map.first([secret])).toEqual([shown]);
    expect(map.done([secret])).toMatchObject({ taken: 0, hiddenAgain: [] });
    expect(map.open()).toEqual([]);
    // Shown once more under another id
    await map.readTraces();
    map.done([straight]);
    expect([id, shown]).not.toContain(map.open()[0].id);

    // By hand it gets an id nobody derives, and stays
    const { map: other } = await hidden();
    other.state.roads = showLine(other.state.roads, other.state.roads.lines[0].id, other.newId);
    expect(other.first([secret])).toEqual([]);
    other.done([secret]);
    expect(other.open()).toHaveLength(1);
  });

  it('replace only what the DM was asked about', () => {
    const map = drawing();
    const other = line(2, [[50, 50], [60, 50]]);
    const moved = line(2, [[50, 50], [60, 55]]);
    map.done([straight, other]);
    const own = (index: number, points: RoadLine['points']) => void (map.state.roads = { ...map.state.roads, lines: map.state.roads.lines.map((road, at) => (at === index ? { ...road, own: true, points } : road)) });
    own(0, [{ x: 1, y: 1 }, { x: 9, y: 9 }]);
    const asked = map.asked([bent, moved]);
    expect(asked).toHaveLength(1);
    // Another DM works on the other road while the picture is on its way
    const theirs = [{ x: 500, y: 500 }, { x: 640, y: 640 }];
    own(1, theirs);
    expect(map.done([bent, moved], 'replace', asked)).toMatchObject({ taken: 1, waiting: [{ source: sources.get(other.id) }] });
    expect(map.open().map(({ points }) => points)).toEqual([[{ x: 100, y: 100 }, { x: 200, y: 250 }, { x: 300, y: 100 }], theirs]);
    // The next "Done" asks, and an answer counts for no change after it
    const again = map.asked([bent, moved]);
    expect(again).toHaveLength(1);
    own(1, [{ x: 500, y: 500 }, { x: 700, y: 600 }]);
    expect(map.done([bent, moved], 'replace', again).waiting).toHaveLength(1);
    expect(map.done([bent], 'replace', []).waiting).toMatchObject([{ how: 'gone' }]);
    expect(map.open()).toHaveLength(2);
    map.done([bent], 'replace');
    expect(map.open()).toHaveLength(1);
  });

  it('keep the direction a DM gave a river', () => {
    const map = drawing();
    const river = { ...straight, line: 'river' as const };
    map.done([river]);
    map.state.roads = { ...map.state.roads, lines: map.state.roads.lines.map((road) => ({ ...road, own: true, points: [...road.points].reverse() })) };
    expect(map.done([river]).questions).toEqual([]);
    expect(map.open()[0].points).toEqual([{ x: 300, y: 100 }, { x: 100, y: 100 }]);
  });

  it('rest while the drawing is not for travelling, but hide all the same', () => {
    const map = drawing();
    map.done([straight]);
    map.change({ name: 'Mill road' });
    map.state.travel = false;
    expect(map.done([{ ...bent, secret: true }, line(2, [[0, 0], [5, 5]])])).toMatchObject({ taken: 0, questions: [], roads: { off: true } });
    expect(map.open()).toEqual([]);
    expect(map.secret()).toMatchObject([{ name: 'Mill road', points: [{ x: 100, y: 100 }, { x: 300, y: 100 }] }]);
    map.state.travel = true;
    map.done([bent, line(2, [[0, 0], [5, 5]])]);
    expect(map.state.roads.off).toBeUndefined();
    expect(map.open()).toHaveLength(2);
    expect(map.open().find(({ name }) => name)?.points).toHaveLength(3);
  });

  it('are taken from maps in miles unless the DM chose otherwise', () => {
    const [mile, foot] = [{ value: 1, unit: 'mi' }, { value: 5, unit: 'ft' }] as const;
    expect([isForTravel({ cell: mile }), isForTravel({ cell: foot }), isForTravel({ cell: null }), isForTravel({ cell: mile, travel: false }), isForTravel({ cell: foot, travel: true })]).toEqual([true, false, false, false, true]);
    expect(drawing('ft').done([straight])).toMatchObject({ taken: 0, roads: { lines: [], off: true } });
  });

  it('leave out what the map has no room for and say how many', () => {
    const map = drawing();
    expect(map.done(Array.from({ length: 310 }, (_, index) => line(index + 1, [[1, index / 10], [50, index / 10]])))).toMatchObject({ taken: 300, left: 10 });
  });
});

it('refuses damaged traces', () => {
  const good = { part: idOf(1), mark: 'abc', hid: idOf(2) };
  expect(parseTraces([good])).toEqual([good]);
  for (const bad of [null, [{ ...good, part: 'x' }], [{ ...good, hid: true }], [{ ...good, source: idOf(3) }], [{ ...good, mark: '' }], [{ ...good, more: 1 }], [good, good]]) expect(parseTraces(bad)).toBeNull();
});

it('gives every line the same source each time, and another one in every drawing', async () => {
  expect(await sourcesOf(idOf(900), [straight, room(9)])).toEqual(new Map([[straight.id, sources.get(straight.id)]]));
  expect((await sourcesOf(idOf(901), [straight])).get(straight.id)).not.toBe(sources.get(straight.id));
});

it('derives the id of a shown road from what only the drawing holds', async () => {
  const [part, hid] = [idOf(1), idOf(2)];
  const [id] = [...(await shownIdsOf([{ part, mark: 'a', hid }, { part: idOf(3), mark: 'a' }])).values()];
  // Another line with the same road before gives another id, so the old id alone says nothing
  expect((await shownIdsOf([{ part: idOf(4), mark: 'a', hid }])).get(idOf(4))).not.toBe(id);
  expect((await shownIdsOf([{ part, mark: 'b', hid }])).get(part)).toBe(id);
});
