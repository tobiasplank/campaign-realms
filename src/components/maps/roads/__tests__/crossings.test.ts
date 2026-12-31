import { describe, expect, it } from 'vitest';
import type { RoadLine } from '../../../../lib/maps/network/roads';
import { crossingsWith } from '../crossings';
import { withLine, withoutPoint } from '../useRoads';

const line = (id: string, ...points: [number, number][]): RoadLine => ({ id, kind: 'path', terrain: 'forest', points: points.map(([x, y]) => ({ x, y })) });
const east = line('east', [0, 0], [100, 0]);
const north = line('north', [50, -50], [50, 50]);

describe('crossings of a road', () => {
  it('are named with their bridge, and not where a road ends on it', () => {
    const lines = [east, north, line('stub', [20, 0], [20, 40])];
    expect(crossingsWith(east, { lines, bridges: [], hidden: new Set() })).toEqual([{ x: 50, y: 0, other: north, bridge: null }]);
    const bridge = { lines: ['north', 'east'] as [string, string], x: 52, y: 1 };
    expect(crossingsWith(east, { lines, bridges: [bridge], hidden: new Set() })).toMatchObject([{ bridge }]);
  });
});

describe('changing a road', () => {
  it('leaves the roads alone when it is gone', () => {
    const roads = { lines: [east], bridges: [], hidden: new Set<string>() };
    expect(withLine('north', () => north)(roads)).toBe(roads);
    expect(withLine('east', (one) => ({ ...one, name: 'East' }))(roads).lines[0].name).toBe('East');
  });

  it('takes a bend away, but never the last two', () => {
    const course = { kind: 'course' as const, id: 'a', points: [{ x: 0, y: 0 }, { x: 5, y: 5 }, { x: 9, y: 0 }], picked: 1 };
    const less = withoutPoint(course);
    expect([less.points.length, less.picked]).toEqual([2, null]);
    expect(withoutPoint({ ...less, picked: 0 }).points).toHaveLength(2);
  });
});
