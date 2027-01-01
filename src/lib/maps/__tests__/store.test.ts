/** Creating a map and following its marks (plan 09): the calls to the server, which is replaced here */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CampaignKeys } from '../../campaign/keys';
import type { Identity } from '../../crypto/identity';
import type { MapPayload, MapSecretPayload } from '../map';
import type { KnownTargets } from '../marks';
import type { OpenMap } from '../marksStore';
import { hideLine, showLine, type MapRoads, type RoadLine } from '../network/roads';

interface Row {
  kind: string;
  visibility: string;
  payload?: MapPayload | MapSecretPayload;
  revision?: number;
  updatedAt?: string;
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
  const actual = await original<typeof import('../../campaignContent/client')>();
  const outline = () => Promise.resolve(Object.entries(server.rows).map(([id, { kind, visibility, updatedAt = '2026-12-24T12:00:00Z' }]) => ({ id, kind, visibility, rekeyRequired: false, updatedAt })));
  return {
    ...actual,
    fetchContentOutline: outline,
    requestContentOutline: outline,
    fetchCampaignContent: async (_: string, kinds: string[]) => (await outline()).filter(({ kind }) => kinds.includes(kind)),
    openCampaignContent: (_: unknown, { id }: { id: string }) => {
      const { kind, visibility, payload, revision = 1 } = server.rows[id];
      return Promise.resolve(server.locked.includes(id) ? { ok: false } : { ok: true, value: { kind, payload }, handle: { id, visibility, revision } });
    },
    saveCampaignContent: (_: unknown, input: Row & { id?: string; previous?: { id: string; revision: number } }) => {
      const id = input.previous?.id ?? input.id ?? '';
      if (server.refuse && (!server.refuseId || server.refuseId === id)) return Promise.reject(server.refuse);
      // As the database: an id is given once, and a change names the version it was made from
      const stored = server.rows[id] as Row | undefined;
      if ((stored?.revision ?? (stored ? 1 : 0)) !== (input.previous?.revision ?? 0)) return Promise.reject(new actual.ContentRequestError(409, ''));
      const revision = (input.previous?.revision ?? 0) + 1;
      server.rows[id] = { kind: input.kind, visibility: input.visibility, payload: input.payload, revision };
      server.saved.push({ id, kind: input.kind });
      return Promise.resolve({ id, visibility: input.visibility, revision });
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
const dmKey = (seed: number) => new Uint8Array(32).fill(seed);
const keysWith = (key: Uint8Array) => ({ keys: { dm: { key, version: 1 } } }) as unknown as CampaignKeys;
const keys = keysWith(dmKey(1));
const idFor = (mapId: string, key = dmKey(1)) => secretIdOf('c', mapId, key);
const identity = {} as Identity;
const reconcile = () => reconcileMapMarks('c', keys, identity);
const map: MapPayload = { v: 1, title: 'a', folder: '', placeId: null, picture: { width: 9, height: 9, key: '', files: [] }, grid: null, cell: null, north: 0, links: [], places: [{ id: 'p', x: 1, y: 1, nodeId: 'mill' }] };
const secretId = await idFor('m');
const hiddenPart = (mapId: string, places: string[] = [], placeId: string | null = null): Row => ({ kind: 'map_secret', visibility: 'gm', payload: { v: 1, mapId, placeId, places: places.map((nodeId) => ({ id: `h-${nodeId}`, x: 1, y: 1, nodeId })), links: [] } });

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
    expect(server.rows[await idFor(second.handle.id)].payload).toMatchObject({ placeId: 'mill' });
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

  const other = await idFor('n');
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

  it('names a map when the id of its DM part is taken, and tries again', async () => {
    server.rows = { m: { kind: 'map', visibility: 'party', payload: map }, mill: { kind: 'world', visibility: 'gm' } };
    // DM roles don't find a comment of a player among the maps
    server.rows[secretId] = { kind: 'journal_comment', visibility: 'party' };
    expect(await reconcile()).toMatchObject([{ id: 'm', seen: [{ id: 'mill' }], secretLocked: false, retry: true }]);
    expect(server.rows.m.payload).toMatchObject({ places: [{ nodeId: 'mill' }] });
    await removeHiddenMarks('c', 'm', keys, identity);
    expect(server.rows.m.payload).not.toHaveProperty('places');
  });

  it('is not kept from hiding by a row under an id players can compute', async () => {
    // What the id was before it depended on the DM key
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('map_secret:m'))).slice(0, 16);
    [hash[6], hash[8]] = [(hash[6] & 0x0f) | 0x80, (hash[8] & 0x3f) | 0x80];
    const guessed = Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join('').replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-');
    server.rows = { m: { kind: 'map', visibility: 'party', payload: map }, mill: { kind: 'world', visibility: 'gm' }, [guessed]: { kind: 'journal_comment', visibility: 'party' } };
    expect(await reconcile()).toEqual([]);
    expect(guessed).not.toBe(secretId);
    expect(server.rows.m.payload).not.toHaveProperty('places');
    expect(server.rows[secretId].payload).toMatchObject({ places: [{ nodeId: 'mill' }] });
  });

  it('finds the DM part by the map it names, also after a change of the DM key', async () => {
    const before = await idFor('m', dmKey(2));
    server.rows = { m: { kind: 'map', visibility: 'party', payload: map }, mill: { kind: 'world', visibility: 'gm' }, lair: { kind: 'world', visibility: 'gm' }, [before]: hiddenPart('m', ['lair']) };
    expect(await reconcile()).toEqual([]);
    expect(server.saved.map(({ id }) => id)).toEqual([before, 'm']);
    expect(server.rows[before].payload).toMatchObject({ places: [{ nodeId: 'lair' }, { nodeId: 'mill' }] });
  });

  it('puts two DM parts of a map together without losing a mark, wherever it stops', async () => {
    const [first, second] = [secretId, await idFor('m', dmKey(2))].sort();
    const start = () => {
      server.rows = {
        m: { kind: 'map', visibility: 'party', payload: { ...map, places: [] } },
        ...Object.fromEntries(['mill', 'lair', 'cave'].map((id) => [id, { kind: 'world', visibility: 'gm' }])),
        [first]: { ...hiddenPart('m', ['mill', 'cave']), updatedAt: '2026-12-24T11:00:00Z' },
        [second]: hiddenPart('m', ['lair', 'mill'], 'cave'),
      };
    };
    const marks = async () => {
      const [open] = (await loadMaps('c', keys, identity)).maps;
      const { placeId, places } = marksOf(open);
      return [placeId, ...places.map(({ nodeId }) => nodeId).sort()];
    };
    const all = ['cave', 'cave', 'lair', 'mill'];
    for (const refuseId of [first, second]) {
      start();
      expect(await marks()).toEqual(all);
      Object.assign(server, { refuse: new TypeError('line'), refuseId });
      expect(await reconcile()).toMatchObject([{ id: 'm', retry: true }]);
      expect(await marks()).toEqual(all);
    }
    server.refuse = null;
    expect(await reconcile()).toEqual([]);
    expect(await marks()).toEqual(all);
    expect(server.rows[second].payload).toMatchObject({ mapId: 'm', placeId: null, places: [] });
    server.saved = [];
    expect(await reconcile()).toEqual([]);
    expect(server.saved).toEqual([]);
    // Both go with their map
    await deleteMap('c', (await loadMaps('c', keys, identity)).maps[0]);
    expect(server.removed).toEqual(['m', first, second]);
  });

  it('names a DM part it can not open and find the map of, and still hides places', async () => {
    const closed = await idFor('m', dmKey(2));
    server.rows = { m: { kind: 'map', visibility: 'party', payload: map }, mill: { kind: 'world', visibility: 'gm' }, [closed]: { kind: 'map_secret', visibility: 'gm' } };
    server.locked = [closed];
    expect(await reconcile()).toMatchObject([{ id: closed, title: null, secretLocked: true, retry: false }]);
    expect(server.rows.m.payload).not.toHaveProperty('places');
    expect(server.removed).toEqual([]);
    // Without any map it belongs to nothing
    delete server.rows.m;
    delete server.rows[secretId];
    expect(await reconcile()).toEqual([]);
    expect(server.removed).toEqual([closed]);
  });

  it('deletes the DM part together with its map, or later when that failed', async () => {
    server.rows = { m: { kind: 'map', visibility: 'gm', payload: map }, [secretId]: { kind: 'map_secret', visibility: 'gm', payload: { v: 1, mapId: 'm', placeId: null, places: [], links: [] } }, mill: { kind: 'world', visibility: 'party' } };
    await deleteMap('c', { id: 'm', secretIds: [secretId] });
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

describe('roads', () => {
  const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const road = (n: number): RoadLine => ({ id: uuid(n), kind: 'road', terrain: 'hill', points: [{ x: 0, y: n }, { x: 9, y: n }] });
  const known: KnownTargets = { place: () => 'shared', map: () => 'shared' };
  const openMap = async () => (await loadMaps('c', keys, identity)).maps[0];
  const save = (open: OpenMap, change: (roads: MapRoads) => MapRoads) => saveMarks('c', open, { ...marksOf(open), roads: change(marksOf(open).roads) }, known, keys, identity);
  /** What a player's browser gets, and what a DM role sees */
  const forPlayers = () => JSON.stringify(server.rows.m.payload);
  const seen = async () => {
    const { roads } = marksOf(await openMap());
    return roads.lines.map(({ id }) => (roads.hidden.has(id) ? 'hidden' : 'open')).sort();
  };
  const start = (open: number[], hidden: number[]) => {
    server.rows = { mill: { kind: 'world', visibility: 'party' }, m: { kind: 'map', visibility: 'party', payload: { ...map, roads: { lines: open.map(road), bridges: [] } } }, [secretId]: { ...hiddenPart('m'), payload: { v: 1, mapId: 'm', placeId: null, places: [], links: [], roads: { lines: hidden.map(road), bridges: [] } } } };
  };
  let ids = 100;
  const show = (n: number) => (roads: MapRoads) => showLine(roads, uuid(n), () => uuid((ids += 1)));
  const hide = (n: number) => (roads: MapRoads) => hideLine(roads, uuid(n));

  it('leaves nothing of a hidden road on the map, and does not touch the map for hidden ones', async () => {
    start([1, 2], []);
    await save(await openMap(), hide(1));
    expect(forPlayers()).not.toContain(uuid(1));
    expect(await seen()).toEqual(['hidden', 'open']);
    server.saved = [];
    await save(await openMap(), (roads) => ({ ...roads, lines: [...roads.lines, road(3)], hidden: new Set([...roads.hidden, uuid(3)]) }));
    expect(server.saved).toEqual([{ id: secretId, kind: 'map_secret' }]);
  });

  it('writes no roads into the map when all are hidden', async () => {
    start([1], []);
    await save(await openMap(), hide(1));
    expect(server.rows.m.payload).not.toHaveProperty('roads');
  });

  it('finishes hiding when it stopped halfway, and names the road until then', async () => {
    start([1], []);
    Object.assign(server, { refuse: new TypeError('line'), refuseId: 'm' });
    await expect(save(await openMap(), hide(1))).rejects.toThrow();
    expect(await seen()).toEqual(['hidden']);
    expect(await reconcile()).toMatchObject([{ id: 'm', seen: [{ id: uuid(1), kind: 'road' }], retry: true }]);
    server.refuse = null;
    expect(await reconcile()).toEqual([]);
    expect(forPlayers()).not.toContain(uuid(1));
    expect(await seen()).toEqual(['hidden']);
  });

  it('shows a road once, wherever it stops, also when another DM role finishes it', async () => {
    // Before the map holds it, it stays hidden; the next try shows it
    start([], [1]);
    Object.assign(server, { refuse: new TypeError('line'), refuseId: 'm' });
    await expect(save(await openMap(), show(1))).rejects.toThrow();
    server.refuse = null;
    expect(await seen()).toEqual(['hidden']);
    expect(await reconcile()).toEqual([]);
    expect(await seen()).toEqual(['hidden']);
    await save(await openMap(), show(1));
    expect(await seen()).toEqual(['open']);

    // The map holds it, the DM part does too: the follower of another browser cleans up and takes nothing away
    start([], [1]);
    let writes = 0;
    const real = server.rows;
    server.rows = new Proxy(real, {
      set: (target, id: string, row: Row) => {
        target[id] = row;
        writes += 1;
        if (writes === 2) Object.assign(server, { refuse: new TypeError('line'), refuseId: secretId });
        return true;
      },
    });
    await expect(save(await openMap(), show(1))).rejects.toThrow();
    server.rows = real;
    server.refuse = null;
    expect(await seen()).toEqual(['open']);
    expect(await reconcile()).toEqual([]);
    expect(await seen()).toEqual(['open']);
    expect(server.rows[secretId].payload).not.toHaveProperty('roads');
    expect(forPlayers()).not.toContain(uuid(1));
  });

  it('never brings a hidden road back with the older state of another DM role', async () => {
    start([1, 2], []);
    const older = await openMap();
    await save(await openMap(), hide(1));
    await expect(save(older, (roads) => ({ ...roads, lines: [...roads.lines, road(3)] }))).rejects.toMatchObject({ status: 409 });
    expect(forPlayers()).not.toContain(uuid(1));
    // Between the two writes of hiding
    start([1, 2], []);
    const other = await openMap();
    Object.assign(server, { refuse: new TypeError('line'), refuseId: 'm' });
    await expect(save(await openMap(), hide(1))).rejects.toThrow();
    server.refuse = null;
    await save(other, (roads) => ({ ...roads, lines: [...roads.lines, road(3)] }));
    expect(await reconcile()).toEqual([]);
    expect(await seen()).toEqual(['hidden', 'open', 'open']);
    expect(forPlayers()).not.toContain(uuid(1));
  });

  it('takes hidden roads off a map although writing the DM part fails', async () => {
    start([1, 2], [1]);
    await removeHiddenMarks('c', 'm', keys, identity);
    expect(forPlayers()).not.toContain(uuid(1));
    expect(forPlayers()).toContain(uuid(2));
    expect(server.saved).toEqual([{ id: 'm', kind: 'map' }]);
  });
});

