import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { NO_ROADS, type RoadLine } from '../../../../lib/maps/network/roads';
import type { MapScale } from '../../../../lib/maps/network/route';
import type { StoredMeans } from '../../../../lib/maps/travel/meansStore';
import MeansForm from '../MeansForm';
import MeansPanel from '../MeansPanel';
import RoadList from '../RoadList';
import RoutePanel from '../RoutePanel';
import type { MeansOfCampaign } from '../useMeans';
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
const griffon: StoredMeans = { means: { v: 1, id: 'g', name: 'Griffon', way: 'air', speed: 8, hours: 8 }, shared: false, handle: { id: 'g', campaignId: 'c', kind: 'travel_means', visibility: 'gm', key: new Uint8Array(), keyVersion: 1, revision: 1 }, rekeyRequired: false };
const route = (change: Partial<Roads>, scale: MapScale | null = SCALE, own: StoredMeans[] = []) => renderToStaticMarkup(<RoutePanel lang="en" roads={tool(change)} own={own} scale={scale} onClose={nothing} />);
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

describe('means of travel of the campaign', () => {
  const own = (all: StoredMeans[]): MeansOfCampaign => ({ all, failed: false, reload: () => Promise.resolve([]), save: () => Promise.resolve(''), remove: () => Promise.resolve() });
  const panel = (all: StoredMeans[], change: Partial<Roads> = {}) => renderToStaticMarkup(<MeansPanel lang="en" roads={tool(change)} own={own(all)} onClose={nothing} />);

  it('are marked as homebrew and planned with', () => {
    const html = route({ ...chosen, trip: { ...chosen.trip, means: 'g' } }, SCALE, [griffon]);
    expect(html).toContain('Griffon (Homebrew)');
    expect(html).toContain('48 mi., 6 hr, in one day');
    // Nothing a walker chooses
    expect(html).not.toContain('Travel pace');
  });

  it('give way to walking as soon as a DM takes them back', () => {
    const html = route({ ...chosen, trip: { ...chosen.trip, means: 'g' } });
    expect(html).toContain('On foot');
    expect(html).toContain('16 hr, 2 days with 1 camp');
    expect(panel([], { trip: { ...trip, means: 'g' } })).toMatch(/checked=""[^>]*\/><span[^>]*><\/span><span[^>]*><span[^>]*>On foot/);
  });

  it('leave no trace for players while there are none for them', () => {
    const html = panel([]);
    expect(html).not.toMatch(/homebrew|own means|only for DMs/i);
    expect(html).not.toContain('Add your own');
    const dm = panel([griffon], { canEdit: true, trip: { ...trip, means: 'g' } });
    expect(dm).toContain('Through the air, 64 mi. in one day, only for DMs');
    expect(dm).toContain('Edit Griffon');
    expect(panel([{ ...griffon, shared: true }])).toContain('Own means of travel (Homebrew)');
  });

  it('are missing without holding up the others when they can not be read', () => {
    const html = renderToStaticMarkup(<MeansPanel lang="en" roads={tool({})} own={{ ...own([]), failed: true }} onClose={nothing} />);
    expect(html).toContain('could not be loaded');
    expect(html).toContain('By horse or wagon');
  });

  it('are not for players until a DM says so', () => {
    const form = (stored: StoredMeans | null) => renderToStaticMarkup(<MeansForm lang="en" own={own(stored ? [stored] : [])} opened={stored} onDone={nothing} onClose={nothing} />);
    expect(form(null)).toContain('Only DMs see it.');
    expect(form({ ...griffon, shared: true })).toContain('Everyone in the campaign sees it.');
    expect(form(griffon)).toContain('This takes you 64 mi. in one day.');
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
