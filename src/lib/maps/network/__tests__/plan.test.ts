import { describe, expect, it } from 'vitest';
import { layOut } from '../../travel/schedule';
import { dayOf, namesAlong, planJourney, type Journey } from '../plan';
import type { RoadLine } from '../roads';
import type { MapScale } from '../route';

const SCALE: MapScale = { grid: { shape: 'square', size: 10, originX: 0, originY: 0 }, cell: { value: 1, unit: 'mi' } };
const line = (id: string, points: [number, number][], change: Partial<RoadLine> = {}): RoadLine => ({ id, kind: 'road', terrain: 'grassland', points: points.map(([x, y]) => ({ x, y })), ...change });
const coast = line('coast', [[0, 0], [240, 0]], { name: 'Coast road' });
const plan = (change: Partial<Journey>) => planJourney({ lines: [coast], bridges: [], stops: [{ x: 0, y: 0 }, { x: 240, y: 0 }], scale: SCALE, means: 'foot', pace: 'normal', ...change });

describe('planning a journey', () => {
  it('takes a day for 24 miles at a normal pace', () => {
    const [route] = plan({});
    expect([route.miles, route.minutes]).toEqual([24, 480]);
    expect(layOut(route.minutes, dayOf(route, 'foot'))).toHaveLength(1);
    expect(plan({ means: 'mount' })).toEqual([route]);
  });

  it('leads cross-country to a stop beside the road, there and back in the middle of a journey', () => {
    const [end] = plan({ stops: [{ x: 0, y: 0 }, { x: 100, y: 20 }] });
    expect(end.sections.map(({ line: id, miles }) => [id, miles])).toEqual([['coast', 10], [null, 2]]);
    const [middle] = plan({ stops: [{ x: 0, y: 0 }, { x: 100, y: 20 }, { x: 240, y: 0 }] });
    expect(middle.miles).toBe(28);
  });

  it('starts on the network that reaches every stop, not on a closer dead end', () => {
    const lonely = line('lonely', [[-5, 5], [20, 5]]);
    const [route] = plan({ lines: [lonely, coast], stops: [{ x: 0, y: 4 }, { x: 240, y: 0 }] });
    expect(route.sections.at(-1)?.line).toBe('coast');
  });

  it('never speaks of a road the reader did not bring', () => {
    expect(plan({ lines: [] })).toEqual([]);
    expect(plan({ avoid: { lines: ['coast'] } })).toEqual([]);
  });

  it('sails only on water, and through the night when no part leads over land', () => {
    const sea = line('sea', [[0, 0], [240, 0]], { kind: 'sea', terrain: undefined });
    expect(plan({ lines: [sea] })).toEqual([]);
    const [route] = plan({ lines: [sea], means: 'sailing_ship' });
    expect(route.minutes).toBe(12 * 60);
    expect(layOut(route.minutes, dayOf(route, 'sailing_ship'))).toHaveLength(1);
    expect(dayOf(route, 'rowboat').travel).toBe(480);
    const [mixed] = plan({ lines: [sea], means: 'sailing_ship', stops: [{ x: 0, y: 10 }, { x: 240, y: 0 }] });
    expect(dayOf(mixed, 'sailing_ship').travel).toBe(480);
  });

  it('flies straight to the goal', () => {
    const [route] = plan({ lines: [], means: 'airship', stops: [{ x: 0, y: 0 }, { x: 30, y: 40 }] });
    expect([route.miles, route.minutes]).toEqual([5, 37.5]);
  });

  it('offers another way and names both by their roads', () => {
    const forest = line('forest', [[0, 0], [120, 60], [240, 0]], { kind: 'path', name: 'Edge of the wood' });
    const ways = plan({ lines: [coast, forest] });
    const names = new Map([['coast', 'Coast road'], ['forest', 'Edge of the wood']]);
    expect(ways.map((way) => namesAlong(way, (id) => names.get(id)))).toEqual([['Coast road'], ['Edge of the wood']]);
  });
});
