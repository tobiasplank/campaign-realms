import { describe, expect, it } from 'vitest';
import { dayOf, planJourney, type Means } from '../../network/plan';
import type { RoadLine } from '../../network/roads';
import type { MapScale } from '../../network/route';
import { meansSpeedIn, parseTravelMeans, type OwnMeans } from '../means';

const griffon = { v: 1, name: 'Griffon', way: 'air', speed: 8.125, hours: 8 } as const;

it('reads means of travel and nothing else', () => {
  expect(parseTravelMeans(griffon)).toEqual(griffon);
  const sledge = { v: 1, name: 'Sledge', way: 'land', speed: 6, hours: 10.5, slowed: true };
  expect(parseTravelMeans(sledge)).toEqual(sledge);
  for (const change of [{ v: 2 }, { name: '' }, { name: '  ' }, { name: 'x'.repeat(61) }, { way: 'sea' }, { speed: 0 }, { speed: 1001 }, { speed: Number.NaN }, { speed: '8' }, { hours: 0.5 }, { hours: 24.5 }, { slowed: true }, { slowed: false }, { shared: false }]) expect(parseTravelMeans({ ...griffon, ...change })).toBeNull();
  expect(parseTravelMeans(null)).toBeNull();
});

it('is slowed by terrain only when that was chosen, less on a good road', () => {
  expect(meansSpeedIn({ speed: 8 }, 'mountain', false)).toBe(8);
  const slowed = { speed: 8, slowed: true } as const;
  expect([meansSpeedIn(slowed, 'grassland', false), meansSpeedIn(slowed, 'forest', false), meansSpeedIn(slowed, 'mountain', false), meansSpeedIn(slowed, 'mountain', true)]).toEqual([8, 8, 6, 8]);
});

describe('a journey with means of the campaign', () => {
  const SCALE: MapScale = { grid: { shape: 'square', size: 10, originX: 0, originY: 0 }, cell: { value: 1, unit: 'mi' } };
  const line = (id: string, points: [number, number][], change: Partial<RoadLine> = {}): RoadLine => ({ id, kind: 'path', terrain: 'mountain', points: points.map(([x, y]) => ({ x, y })), ...change });
  const own = (change: Partial<OwnMeans>): OwnMeans => ({ ...griffon, id: 'own', ...change });
  const plan = (means: Means, lines: RoadLine[], stops = [{ x: 0, y: 0 }, { x: 240, y: 0 }]) => planJourney({ lines, bridges: [], stops, scale: SCALE, means, pace: 'normal' });
  const minutes = (means: Means, lines: RoadLine[], stops?: { x: number; y: number }[]) => plan(means, lines, stops).map((route) => Math.round(route.minutes));

  it('flies straight to the goal, as many hours a day as it can', () => {
    const [route] = plan(own({ speed: 4 }), []);
    expect([route.miles, route.minutes, dayOf(route, own({ hours: 5 })).travel]).toEqual([24, 360, 300]);
  });

  it('keeps to roads on land, and leaves them as fast as it is', () => {
    const pass = line('pass', [[0, 0], [240, 0]]);
    expect(minutes(own({ way: 'land', speed: 8 }), [pass])).toEqual([180]);
    expect(minutes(own({ way: 'land', speed: 8, slowed: true }), [pass])).toEqual([240]);
    expect(minutes(own({ way: 'land', speed: 8 }), [pass], [{ x: 0, y: 80 }, { x: 240, y: 0 }])).toEqual([240]);
    expect(minutes(own({ way: 'land' }), [line('river', [[0, 0], [240, 0]], { kind: 'river', terrain: undefined })])).toEqual([]);
  });

  it('swims with and against a current, and walks on land', () => {
    const river = (current: number) => line('river', [[0, 0], [240, 0]], { kind: 'river', terrain: undefined, current });
    const back = [{ x: 240, y: 0 }, { x: 0, y: 0 }];
    const turtle = own({ way: 'water', speed: 5, hours: 20 });
    expect(minutes(turtle, [river(3)])).toEqual([180]);
    expect(minutes(turtle, [river(3)], back)).toEqual([720]);
    expect(minutes(turtle, [river(5)], back)).toEqual([]);
    const [afloat] = plan(turtle, [river(3)]);
    expect(dayOf(afloat, turtle).travel).toBe(1200);
    // Two miles on foot to the bank take 40 minutes, and walkers rest at night
    const [mixed] = plan(turtle, [river(3)], [{ x: 0, y: 20 }, { x: 240, y: 0 }]);
    expect([Math.round(mixed.minutes), dayOf(mixed, turtle).travel]).toEqual([220, 480]);
  });
});
