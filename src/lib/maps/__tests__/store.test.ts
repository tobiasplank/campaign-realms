/** Creating a map and following its marks (plan 09): the calls to the server, which is replaced here */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CampaignKeys } from '../../campaign/keys';
import type { Identity } from '../../crypto/identity';
import type { MapPayload, MapSecretPayload } from '../map';
import type { KnownTargets } from '../marks';

interface Row {
  kind: string;
  visibility: string;
  payload?: MapPayload | MapSecretPayload;
}
const server = vi.hoisted(() => ({
  rows: {} as Record<string, Row>,
  /** Rows that can't be opened */
  locked: [] as string[],
  saved: [] as { id: string; kind: string }[],
  removed: [] as string[],
  takenBack: [] as string[],
  uploadedFor: '',
  uploadTakes: 0,
  refuse: null as Error | null,
  /** Only this row is refused; '' for all */
  refuseId: '',
}));

vi.mock('../client', () => ({ deleteMapFiles: (_: string, paths: string[]) => Promise.resolve(void server.takenBack.push(...paths)) }));
vi.mock('../upload', async (original) => ({
  ...(await original<object>()),
  uploadMapPicture: ({ mapId }: { mapId: string }) => {
    server.uploadedFor = mapId;
    vi.setSystemTime(Date.now() + server.uploadTakes);
    return Promise.resolve({ width: 1, height: 1, key: '', files: [{ path: 'new', lengths: [1] }] });
  },
}));
vi.mock('../../campaignContent/client', async (original) => {
  const outline = () => Promise.resolve(Object.entries(server.rows).map(([id, { kind, visibility }]) => ({ id, kind, visibility, rekeyRequired: false, updatedAt: '2026-12-24T12:00:00Z' })));
  return {
    ...(await original<object>()),
    fetchContentOutline: outline,
    requestContentOutline: outline,
    fetchCampaignContent: async (_: string, kinds: string[]) => (await outline()).filter(({ kind }) => kinds.includes(kind)),
    openCampaignContent: (_: unknown, { id }: { id: string }) => {
      const { kind, visibility, payload } = server.rows[id];
      return Promise.resolve(server.locked.includes(id) ? { ok: false } : { ok: true, value: { kind, payload }, handle: { id, visibility } });
    },
    saveCampaignContent: (_: unknown, input: Row & { id?: string; previous?: { id: string } }) => {
      const id = input.previous?.id ?? input.id ?? '';
      if (server.refuse && (!server.refuseId || server.refuseId === id)) return Promise.reject(server.refuse);
      server.rows[id] = { kind: input.kind, visibility: input.visibility, payload: input.payload };
      server.saved.push({ id, kind: input.kind });
      return Promise.resolve({ id, visibility: input.visibility });
    },
    deleteCampaignContent: (_: string, id: string) => {
      delete server.rows[id];
      server.removed.push(id);
      return Promise.resolve();
    },
  };
});

const { ContentRequestError } = await import('../../campaignContent/client');
const { createMap, deleteMap } = await import('../store');
const { loadMaps, marksOf, reconcileMapMarks, removeHiddenMarks, saveMarks, secretIdOf, takeOffMaps } = await import('../marksStore');
const keys = {} as CampaignKeys;
const identity = {} as Identity;
const reconcile = () => reconcileMapMarks('c', keys, identity);
const map: MapPayload = { v: 1, title: 'a', folder: '', placeId: null, picture: { width: 9, height: 9, key: '', files: [] }, grid: null, cell: null, north: 0, links: [], places: [{ id: 'p', x: 1, y: 1, nodeId: 'mill' }] };
const secretId = await secretIdOf('m');

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  Object.assign(server, { rows: {}, locked: [], saved: [], removed: [], takenBack: [], uploadedFor: '', uploadTakes: 0, refuse: null, refuseId: '' });
  return () => vi.useRealTimers();
});

describe('createMap', () => {
  const create = () => createMap({ campaignId: 'c', title: 'a', folder: '', placeId: null, picture: new Blob([]) }, keys, identity);

  it('saves the map under the id its files were sent with', async () => {
    const { handle } = await create();
    expect(handle.id).toBe(server.uploadedFor);
    expect(server.takenBack).toEqual([]);
  });

  it('gives up an upload that took so long that the nightly check may have deleted files', async () => {
    server.uploadTakes = 13 * 60 * 60 * 1000;
    await expect(create()).rejects.toMatchObject({ problem: 'failed' });
    expect(server.takenBack).toEqual(['new']);
  });

  it('takes the files back only when the map was refused for certain', async () => {
    server.refuse = new Error('broken line');
    await expect(create()).rejects.toThrow();
    expect(server.takenBack).toEqual([]);
    server.refuse = new ContentRequestError(403, '');
    await expect(create()).rejects.toThrow();
    expect(server.takenBack).toEqual(['new']);
  });
});

describe('the place of a new map', () => {
  const create = () => createMap({ campaignId: 'c', title: 'a', folder: '', placeId: 'mill', picture: new Blob([]) }, keys, identity);

  it('stands in the map when players know it, otherwise only in the DM part', async () => {
    server.rows = { mill: { kind: 'world', visibility: 'party' } };
    const { handle } = await create();
    expect(server.rows[handle.id].payload).toMatchObject({ placeId: 'mill' });
    server.rows = { mill: { kind: 'world', visibility: 'gm' } };
    const second = await create();
    expect(second.placed).toBe(true);
    expect(server.rows[second.handle.id].payload).toMatchObject({ placeId: null });
    expect(server.rows[await secretIdOf(second.handle.id)].payload).toMatchObject({ placeId: 'mill' });
  });
});

describe('a new title and folder', () => {
  const known: KnownTargets = { place: () => 'shared', map: () => 'shared' };
  const save = async (details: { title: string; folder: string }, places = map.places ?? []) => {
    server.rows = { m: { kind: 'map', visibility: 'party', payload: map } };
    const [open] = (await loadMaps('c', keys, identity)).maps;
    return saveMarks('c', open, { ...marksOf(open), places }, known, keys, identity, details);
  };

  it('are stored once, also together with the marks', async () => {
    expect(await save({ title: 'b', folder: 'x' })).toBe(true);
    expect(server.saved).toEqual([{ id: 'm', kind: 'map' }]);
    expect(server.rows.m.payload).toMatchObject({ title: 'b', folder: 'x', places: [{ nodeId: 'mill' }] });
    server.saved = [];
    await save({ title: 'b', folder: '' }, []);
    expect(server.saved).toEqual([{ id: 'm', kind: 'map' }]);
    expect(server.rows.m.payload).toMatchObject({ title: 'b' });
    expect(server.rows.m.payload).not.toHaveProperty('places');
  });
  it('store nothing when they stay the same', async () => {
    expect(await save({ title: 'a', folder: '' })).toBe(false);
    expect(server.saved).toEqual([]);
  });
});

describe('takeOffMaps', () => {
  beforeEach(() => {
    server.rows = { m: { kind: 'map', visibility: 'party', payload: map }, mill: { kind: 'world', visibility: 'gm' } };
  });
  it('is true once no map players see shows the place', async () => {
    expect(await takeOffMaps('c', 'mill', keys, identity)).toBe(true);
    expect(server.rows.m.payload).not.toHaveProperty('places');
  });
  it('is false while one still does, or can not be opened', async () => {
    server.refuse = new Error('broken line');
    expect(await takeOffMaps('c', 'mill', keys, identity)).toBe(false);
    server.refuse = null;
    server.locked = ['m'];
    expect(await takeOffMaps('c', 'mill', keys, identity)).toBe(false);
  });
});

describe('reconcileMapMarks', async () => {
  it('moves a place that was hidden, and back', async () => {
    server.rows = { m: { kind: 'map', visibility: 'party', payload: map }, mill: { kind: 'world', visibility: 'gm' } };
    expect(await reconcile()).toEqual([]);
    expect(server.saved).toEqual([{ id: secretId, kind: 'map_secret' }, { id: 'm', kind: 'map' }]);
    expect(server.rows.m.payload).not.toHaveProperty('places');
    expect(server.rows[secretId]).toMatchObject({ visibility: 'gm', payload: { mapId: 'm', places: [{ nodeId: 'mill' }] } });
    server.saved = [];
    expect(await reconcile()).toEqual([]);
    expect(server.saved).toEqual([]);

    server.rows.mill.visibility = 'party';
    expect(await reconcile()).toEqual([]);
    expect(server.rows.m.payload).toMatchObject({ places: [{ nodeId: 'mill' }] });
    expect(server.rows[secretId].payload).toMatchObject({ places: [] });
  });

  const other = await secretIdOf('n');
  const two = () => ({ m: { kind: 'map', visibility: 'party', payload: map }, n: { kind: 'map', visibility: 'party', payload: { ...map, title: 'b' } }, mill: { kind: 'world', visibility: 'gm' } });

  it('hides places on the other maps when one can not be opened, and names that one', async () => {
    server.rows = two();
    server.locked = ['m'];
    expect(await reconcile()).toMatchObject([{ id: 'm', title: null, savedAt: '2026-12-24T12:00:00Z', retry: false }]);
    expect(server.saved.map(({ id }) => id)).toEqual([other, 'n']);
  });

  it('never writes a DM part anew that can not be opened, and names its map only when a place has to go there', async () => {
    server.rows = { ...two(), [secretId]: { kind: 'map_secret', visibility: 'gm' } };
    server.locked = [secretId];
    expect(await reconcile()).toMatchObject([{ id: 'm', title: 'a', secretLocked: true, seen: [{ id: 'mill', kind: 'place' }], retry: false }]);
    expect(server.saved.map(({ id }) => id)).toEqual([other, 'n']);
    // Nothing players may not see, but what lies in the DM part can't come back
    server.rows.mill.visibility = 'party';
    expect(await reconcile()).toMatchObject([{ id: 'm', secretLocked: true, seen: [], waiting: [] }]);
  });

  it('takes hidden places off a map whose DM part can not be opened, and touches nothing else', async () => {
    server.rows = { ...two(), [secretId]: { kind: 'map_secret', visibility: 'gm' }, inn: { kind: 'world', visibility: 'party' } };
    server.rows.m.payload = { ...map, placeId: 'mill', places: [...(map.places ?? []), { id: 'q', x: 2, y: 2, nodeId: 'inn' }] };
    server.locked = [secretId];
    await removeHiddenMarks('c', 'm', keys, identity);
    expect(server.saved).toEqual([{ id: 'm', kind: 'map' }]);
    expect(server.rows.m.payload).toMatchObject({ placeId: null, places: [{ nodeId: 'inn' }] });
  });

  it('names places the map has no room for', async () => {
    const places = Array.from({ length: 300 }, (_, n) => ({ id: `p${n}`, x: 1, y: 1, nodeId: `v${n}` }));
    server.rows = {
      m: { kind: 'map', visibility: 'party', payload: { ...map, places } },
      [secretId]: { kind: 'map_secret', visibility: 'gm', payload: { v: 1, mapId: 'm', placeId: null, places: [{ id: 'h', x: 1, y: 1, nodeId: 'mill' }], links: [] } },
      mill: { kind: 'world', visibility: 'party' },
      ...Object.fromEntries(places.map(({ nodeId }) => [nodeId, { kind: 'world', visibility: 'party' }])),
    };
    expect(await reconcile()).toMatchObject([{ id: 'm', waiting: [{ id: 'mill' }], seen: [], retry: false }]);
    expect(server.saved).toEqual([]);
  });

  it('goes on after a map that could not be saved', async () => {
    server.rows = two();
    Object.assign(server, { refuse: new ContentRequestError(413, ''), refuseId: secretId });
    expect(await reconcile()).toMatchObject([{ id: 'm', title: 'a', seen: [{ id: 'mill' }], retry: false }]);
    expect(server.saved.map(({ id }) => id)).toEqual([other, 'n']);
    server.refuse = new TypeError('line');
    expect(await reconcile()).toMatchObject([{ id: 'm', retry: true }]);
  });

  it('names no map that only DM roles read', async () => {
    server.rows = two();
    server.rows.m.visibility = 'gm';
    server.locked = ['m'];
    expect(await reconcile()).toEqual([]);
  });

  it('leaves it to another DM role that was faster', async () => {
    server.rows = { m: { kind: 'map', visibility: 'party', payload: map }, mill: { kind: 'world', visibility: 'gm' } };
    server.refuse = new ContentRequestError(409, '');
    expect(await reconcile()).toEqual([]);
  });

  it('deletes the DM part together with its map, or later when that failed', async () => {
    server.rows = { m: { kind: 'map', visibility: 'gm', payload: map }, [secretId]: { kind: 'map_secret', visibility: 'gm', payload: { v: 1, mapId: 'm', placeId: null, places: [], links: [] } }, mill: { kind: 'world', visibility: 'party' } };
    await deleteMap('c', 'm');
    expect(server.removed).toEqual(['m', secretId]);
    server.rows = { [secretId]: { kind: 'map_secret', visibility: 'gm', payload: { v: 1, mapId: 'm', placeId: null, places: [], links: [] } } };
    await reconcile();
    expect(server.rows).toEqual({});
  });

  it('marks a place that has a map of its own, also a hidden one, and takes that back', async () => {
    const own = { kind: 'map', visibility: 'gm', payload: { ...map, title: 'town', placeId: 'mill', places: [] } };
    server.rows = { m: { kind: 'map', visibility: 'party', payload: map }, town: own, mill: { kind: 'world', visibility: 'party' } };
    await reconcile();
    expect(server.rows.m.payload).toMatchObject({ places: [{ nodeId: 'mill', ownMap: true }] });
    server.saved = [];
    await reconcile();
    expect(server.saved).toEqual([]);
    // Nobody knows what a map that can't be opened shows
    server.locked = ['town'];
    await reconcile();
    expect(server.saved).toEqual([]);
    server.locked = [];
    delete server.rows.town;
    await reconcile();
    expect(server.rows.m.payload).toMatchObject({ places: [{ nodeId: 'mill' }] });
    expect(JSON.stringify(server.rows.m.payload)).not.toContain('ownMap');
  });
});
