/** Roads of a drawing on its finished map: they come over by themselves, and nothing of the DM's own or hidden is lost on the way */
import { describe, expect, it } from 'vitest';
import { crossingsOf } from '../../network/graph';
import { hideLine, NO_ROADS, parseRoads, showLine, splitRoads, type MapRoads, type RoadLine } from '../../network/roads';
import type { CellPoint } from '../outline';
import type { DrawingPart, LinePart } from '../parts';
import { hiddenFirst, isForTravel, withDrawnRoads, type DrawnRoads } from '../roads';
import { parseTraces, type RoadTrace } from '../traces';
import { idOf, room } from './examples';

const pixels = 10;
const size = { width: 1000, height: 640 };
const line = (number: number, points: [number, number][], change: Partial<LinePart> = {}): LinePart => ({ id: idOf(number), kind: 'line', order: 0, line: 'road', material: 'gravel@1', points: points.map(([x, y]): CellPoint => ({ x, y })), width: 1, ...change });

/** A drawing and its map, one "Done" after the other */
function drawing(cell: 'mi' | 'ft' = 'mi') {
  let next = 1000;
  const newId = () => idOf(next++);
  const state = { roads: NO_ROADS as MapRoads, traces: [] as RoadTrace[], travel: undefined as boolean | undefined };
  const settings = () => ({ travel: state.travel, cell: { value: 1, unit: cell }, finished: { pixels, digest: '', roads: state.traces } }) as const;
  return {
    state,
    first: (parts: DrawingPart[]) => hiddenFirst(settings(), parts, state.roads),
    done(parts: DrawingPart[], replace = false): DrawnRoads {
      const result = withDrawnRoads({ settings: settings(), parts, roads: state.roads, pixels, size, replace, newId });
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
    replaced.done([bent], true);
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
    // Shown on the map on purpose: another "Done" leaves it open, also with a new course
    map.state.roads = showLine(map.state.roads, map.state.roads.lines[0].id, map.newId);
    map.done([secret]);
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
  const good = { part: idOf(1), source: idOf(2), mark: 'abc' };
  expect(parseTraces([good])).toEqual([good]);
  for (const bad of [null, [{ ...good, part: 'x' }], [{ ...good, hid: false }], [{ ...good, mark: '' }], [{ ...good, more: 1 }], [good, good]]) expect(parseTraces(bad)).toBeNull();
});
