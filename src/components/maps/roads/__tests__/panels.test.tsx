import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { NO_ROADS, type RoadLine } from '../../../../lib/maps/network/roads';
import type { MapScale } from '../../../../lib/maps/network/route';
import RoadList from '../RoadList';
import RoutePanel from '../RoutePanel';
import type { Roads, Trip } from '../useRoads';

const SCALE: MapScale = { grid: { shape: 'square', size: 10, originX: 0, originY: 0 }, cell: { value: 1, unit: 'mi' } };
const coast: RoadLine = { id: 'coast', kind: 'road', terrain: 'grassland', name: 'Coast road', points: [{ x: 0, y: 0 }, { x: 480, y: 0 }] };
const pass: RoadLine = { id: 'pass', kind: 'path', terrain: 'mountain', points: [{ x: 0, y: 0 }, { x: 480, y: 0 }] };
const places = [{ nodeId: 'a', name: 'Salt Harbour', x: 0, y: 0 }, { nodeId: 'b', name: 'High Rock', x: 480, y: 0 }];
const trip: Trip = { from: null, to: null, via: [], means: 'foot', pace: 'normal', avoidWater: false, avoidHidden: false, avoid: [], own: [], ownTerrain: 'grassland' };
const nothing = () => undefined;
const tool = (change: Partial<Roads>): Roads => ({
  mode: { kind: 'plan', picking: null },
  setMode: nothing,
  roads: { ...NO_ROADS, lines: [coast] },
  places,
  trip,
  change: nothing,
  setStop: nothing,
  stops: [null, null],
  ways: { routes: [], chosen: 0 },
  setWays: nothing,
  scale: { current: 1 },
  snap: (spot) => spot,
  onPoint: undefined,
  over: null,
  store: () => Promise.resolve(true),
  canEdit: false,
  busy: false,
  open: nothing,
  close: nothing,
  back: () => true,
  finish: () => Promise.resolve(),
  ...change,
});
const route = (change: Partial<Roads>, scale: MapScale | null = SCALE) => renderToStaticMarkup(<RoutePanel lang="en" roads={tool(change)} scale={scale} onClose={nothing} />);
const chosen = { trip: { ...trip, from: { nodeId: 'a' }, to: { nodeId: 'b' } }, stops: [places[0], places[1]] };

describe('planning a route', () => {
  it('says how far it is and how many days it takes', () => {
    const html = route(chosen);
    expect(html).toContain('Coast road');
    expect(html).toContain('48 mi');
    expect(html).toContain('16 hr, 2 days with 1 camp');
  });

  it('names the straight line only when the road goes a long way round', () => {
    expect(route(chosen)).not.toContain('Straight ahead');
    const round: RoadLine = { ...coast, points: [{ x: 0, y: 0 }, { x: 240, y: 300 }, { x: 480, y: 0 }] };
    const html = route({ ...chosen, roads: { ...NO_ROADS, lines: [round] } });
    expect(html).toContain('Straight ahead it is about 48 mi.');
    expect(route({ ...chosen, trip: { ...chosen.trip, own: [places[0], places[1]] }, roads: { ...NO_ROADS, lines: [round] } })).not.toContain('Straight ahead');
  });

  it('gives no times without a scale and says who can set one', () => {
    expect(route(chosen, null)).toContain('As soon as your DM sets one');
  });

  it('says so when no road leads there', () => {
    expect(route({ ...chosen, roads: NO_ROADS })).toContain('No road on this map connects these places');
  });
});

describe('the list of roads', () => {
  const list = (change: Partial<Roads>) => renderToStaticMarkup(<RoadList lang="en" roads={tool({ mode: { kind: 'list', picked: null }, ...change })} scale={SCALE} drawn={false} onClose={nothing} />);

  it('marks what only DM roles see, and offers drawing to nobody else', () => {
    const dm = list({ canEdit: true, roads: { lines: [coast, pass], bridges: [], hidden: new Set(['pass']) } });
    expect(dm).toContain('Path, Mountain, 48 mi., only DMs');
    expect(dm).toContain('Draw a road');
    expect(list({})).not.toContain('Draw a road');
  });
});
