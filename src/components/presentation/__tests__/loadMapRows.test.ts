import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Opened } from '../../../lib/presentation/store';

const maps = vi.fn();
const groups = vi.fn();
const fogs = vi.fn();
const views = vi.fn();
vi.mock('../../../lib/maps/marksStore', () => ({ loadMaps: () => maps() }));
vi.mock('../../../lib/world', () => ({ loadWorldNodes: async () => [] }));
vi.mock('../../../lib/campaign/parties', () => ({ loadParties: async () => [] }));
vi.mock('../../../lib/campaign/characterCards', () => ({ characterNames: async () => new Map() }));
vi.mock('../../../lib/characters/client', () => ({ fetchCampaignRecords: async () => [] }));
vi.mock('../../../lib/maps/fog/client', () => ({ fetchFogGroups: async () => groups() }));
vi.mock('../../../lib/maps/fog/store', () => ({ isFogged: (open: { map: { payload: { fog?: unknown } } }) => open.map.payload.fog !== undefined, loadFogsOf: async () => fogs() }));
vi.mock('../../../lib/maps/fog/views', () => ({
  openViews: async (_campaign: string, heads: { id: string }[]) => ({ views: views().filter(({ id }: { id: string }) => heads.some((head) => head.id === id)), locked: 0 }),
  seenMaps: (found: { id: string }[]) => found.map(() => ({ scene: { size: { width: 100, height: 100 }, start: { x: 0, y: 0 }, parts: [], fog: null }, title: 'Inn', grid: null, places: [] })),
}));
vi.mock('../../../lib/maps/view/scene', () => ({ sceneOfMap: () => ({ size: { width: 100, height: 100 }, start: { x: 0, y: 0 }, parts: [], fog: null }) }));

const { loadMapRows } = await import('../loadMapRows');
const { stageIdOf } = await import('../../../lib/presentation/mapStore');

const id = (n: number) => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const context = { campaignId: id(1), keys: { keys: { dm: { key: new Uint8Array(32) } } }, identity: {} } as unknown as Opened;
const MAP = id(2);
const picture = { files: [{ path: 'whole.bin' }] };
const fogged = { id: MAP, map: { payload: { title: 'Inn', folder: '', picture, fog: {}, places: [], grid: null }, record: { visibility: 'gm' } } };
const fogOf = (group: string, view: string, files = 1) => ({ view, group, fog: { picture: 'whole.bin', files: Array.from({ length: files }, () => ({})) }, head: { payload: { first: 0, keys: [] } } });
const opened = (...own: unknown[]) => new Map([[MAP, { status: 'fulfilled', value: own }]]);

beforeEach(() => {
  maps.mockReturnValue({ maps: [fogged], locked: [] });
  groups.mockReturnValue([{ map: MAP, group: 'p:a' }]);
  fogs.mockReturnValue(opened(fogOf('p:a', 'view-a')));
  views.mockReturnValue([{ id: 'view-a' }]);
});

const look = async (group: string | null = 'p:a') => {
  const lying = await stageIdOf(context, MAP, group);
  const { list, unclear } = await loadMapRows(context, 'en', lying);
  return { map: list.some(({ stageIds }) => stageIds.includes(lying)), versions: list.flatMap(({ versions }) => versions).filter(({ stageId }) => stageId === lying).length, unclear: unclear.includes(lying) };
};

describe('what lies on the table', () => {
  it('is known when the view of its group opens', async () => {
    expect(await look()).toEqual({ map: true, versions: 1, unclear: false });
  });

  it('is unclear, not gone, while the view of its group can not be opened', async () => {
    views.mockReturnValue([]);
    expect(await look()).toEqual({ map: true, versions: 0, unclear: true });
  });

  it('is unclear while the fog of its group or the map itself can not be opened', async () => {
    fogs.mockReturnValue(opened());
    expect(await look()).toEqual({ map: true, versions: 0, unclear: true });
    fogs.mockReturnValue(new Map([[MAP, { status: 'rejected', reason: new Error('broken') }]]));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect((await look()).unclear).toBe(true);
    maps.mockReturnValue({ maps: [], locked: [{ id: MAP }] });
    expect(await look()).toEqual({ map: false, versions: 0, unclear: true });
    expect((await look(null)).unclear).toBe(true);
  });

  it('may surely not be shown any more once everything is covered or the group is gone', async () => {
    fogs.mockReturnValue(opened(fogOf('p:a', 'view-a', 0)));
    expect(await look()).toEqual({ map: true, versions: 0, unclear: false });
    groups.mockReturnValue([]);
    fogs.mockReturnValue(opened());
    expect(await look()).toEqual({ map: false, versions: 0, unclear: false });
  });
});
