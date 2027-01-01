/** Storing fogs in the browser: the server, the uploads and the worker are replaced here */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CampaignKeys } from '../../../campaign/keys';
import type { Identity } from '../../../crypto/identity';
import type { MapPayload } from '../../map';
import type { MakeInput } from '../make';
import type { SealedFog } from '../wire';

// Many tests here draw and seal whole pictures: a busy computer takes longer than the usual five seconds
vi.setConfig({ testTimeout: 30_000 });

const id = (value: number) => `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
const path = (value: number) => `${id(90)}/${id(value)}.bin`;
const key = (value: number) => Buffer.alloc(32, value).toString('base64');

interface Head {
  visibility: string;
  payload: { v: 1; first: number; keys: string[] };
  holders: string[];
}
const server = vi.hoisted(() => ({
  files: new Map<string, Uint8Array>(),
  heads: new Map<string, Head>(),
  fogs: new Map<string, { group: string; revision: number; iv: string; ciphertext: string }>(),
  views: new Map<string, { iv: string; ciphertext: string; files: string[] }>(),
  takenBack: [] as string[],
  saved: [] as { payload: unknown; visibility: string }[],
  lifted: [] as unknown[],
  loads: [] as string[],
  /** Maps of views that lie on another than the first */
  mapOf: new Map<string, string>(),
  /** Which loads were asked for */
  asked: [] as string[],
  members: [] as string[],
  maps: [] as unknown[],
  /** The map as the server has it now */
  newest: null as { id: string; map: { payload: unknown; handle: unknown } } | null,
  /** Happens while the next pictures are made */
  during: [] as (() => Promise<void>)[],
  revisions: 0,
  next: 1000,
  refuse: null as Error | null,
  /** Files the campaign has room for */
  room: Infinity,
  /** Views whose head can't be saved */
  stuck: [] as string[],
}));

vi.mock('../../../api/request', () => ({
  apiFetch: async (address: string) => {
    const name = address.split('/campaign-maps/')[1];
    server.loads.push(name);
    const bytes = server.files.get(name);
    return new Response(bytes ? new Uint8Array(bytes) : null, { status: bytes ? 200 : 404 });
  },
}));
vi.mock('../../client', () => ({ deleteMapFiles: async (_: string, paths: string[]) => void server.takenBack.push(...paths) }));
vi.mock('../../upload', async (original) => ({
  ...(await original<object>()),
  sendPatiently: async (_: unknown, bytes: Uint8Array) => {
    if (server.room <= 0) throw new SendError(413, '');
    server.room -= 1;
    const name = path((server.next += 1));
    server.files.set(name, bytes);
    return name;
  },
}));
vi.mock('../makeBeside', async () => {
  const [{ makeFiles }, { codec }] = [await import('../make'), await import('./pixels')];
  return {
    makeFilesBeside: async (input: MakeInput) => {
      await server.during.shift()?.();
      return makeFiles(input, codec);
    },
  };
});
vi.mock('../client', async (original) => {
  const actual = await original<typeof import('../client')>();
  return {
    ...actual,
    fetchFogs: async () => [...server.fogs].map(([view, fog]) => ({ view, ...fog })),
    fetchFogsOf: async (_: string, maps: string[]) => (server.asked.push('fogs'), [...server.fogs].map(([view, fog]) => ({ view, map: server.mapOf.get(view) ?? maps[0], ...fog }))),
    fetchFogGroups: async () => [...server.fogs].map(([view, { group }]) => ({ view, map: server.mapOf.get(view) ?? id(70), group })),
    fetchViewList: async () => (server.asked.push('list'), [...server.views.keys()].map((view) => ({ id: view, revision: server.revisions }))),
    fetchViews: async (_: string, ids: readonly string[]) => (server.asked.push('views'), ids.flatMap((view) => { const state = server.views.get(view); return state ? [{ id: view, revision: server.revisions, iv: state.iv, ciphertext: state.ciphertext }] : []; })),
    sendFogs: async (_: string, __: string, groups: readonly SealedFog[]) => {
      if (server.refuse) throw server.refuse;
      if (groups.some(({ view, revision }) => (server.fogs.get(view)?.revision ?? 0) + 1 !== revision)) throw new actual.FogRequestError(409, '');
      server.revisions += 1;
      for (const { view, group, revision, iv, ciphertext, seen } of groups) {
        server.fogs.set(view, { group: group ?? server.fogs.get(view)?.group ?? '', revision, iv, ciphertext });
        if (seen && 'iv' in seen) server.views.set(view, seen);
        else if (seen) server.views.delete(view);
      }
    },
    sendLift: async (_: string, lift: unknown) => void server.lifted.push(lift),
  };
});
// Maps without figures; with them: figures/__tests__/step.test.ts
vi.mock('../../figures/client', () => ({ fetchBoard: async () => ({ board: null, copies: [] }) }));
vi.mock('../../marksStore', async (original) => ({ ...(await original<object>()), loadMaps: async () => ({ maps: server.maps, locked: [], secretRows: [] }) }));
vi.mock('../../../wiki/store', async (original) => ({
  ...(await original<object>()),
  fetchWikiRecipients: async () => ({}),
  audiencePlan: (_: string, __: unknown, record: { holders: string[]; visibility: string } | null) => ({
    visibility: server.members.length > 0 ? 'selected' : 'gm',
    recipients: server.members.map((userId) => ({ userId })),
    stale: record?.visibility === 'gm' ? server.members.length > 0 : [...(record?.holders ?? [])].sort().join() !== [...server.members].sort().join(),
  }),
}));
vi.mock('../../../campaignContent/client', async (original) => {
  const handleOf = (view: string, { visibility, holders }: Head) => ({ id: view, visibility, holders });
  const save = async (_: unknown, input: { kind: string; visibility: string; payload: Head['payload']; previous?: { id: string }; recipients?: { userId: string }[] }) => {
    server.saved.push({ payload: input.payload, visibility: input.visibility });
    if (input.kind !== 'map_view') return {};
    const view = input.previous?.id ?? id((server.next += 1));
    if (server.stuck.includes(view)) throw new Error('line');
    const head = { visibility: input.visibility, payload: input.payload, holders: (input.recipients ?? []).map(({ userId }) => userId) };
    server.heads.set(view, head);
    return handleOf(view, head);
  };
  return {
    ...(await original<object>()),
    fetchContentOutline: async () => [...server.heads.keys()].map((view) => ({ id: view, kind: 'map_view' })),
    fetchCampaignContent: async () => [...server.heads].map(([view, head]) => ({ id: view, ...head })),
    requestContentRow: async () => server.newest && { id: server.newest.id, kind: 'map', open: server.newest.map },
    openCampaignContent: async (_: unknown, record: Head & { id: string; open?: { payload: unknown; handle: unknown } }) => record.open ? { ok: true, value: { kind: 'map', payload: record.open.payload }, handle: record.open.handle } : ({ ok: true, value: { payload: record.payload }, handle: handleOf(record.id, record) }),
    saveCampaignContent: save,
    sealCampaignContent: async (_: unknown, input: unknown) => ({ body: input, handle: {} }),
    deleteCampaignContent: async (_: string, view: string) => void server.heads.delete(view),
  };
});

const { FogRequestError } = await import('../client');
const { changeFog, isFogConflict, isFogged, liftFog, loadGroupFogs, isNoRoom, reconcileViewAudiences, storeFogs, switchFogOn } = await import('../store');
const { newMemory, refreshViews } = await import('../refresh');
const { SendError } = await import('../../upload');
const { coveredMask, withShape } = await import('../mask');
const { openView } = await import('../seal');
const { lockTile, openTile, tileKey } = await import('../../tileKeys');
const { packPlan, tileName } = await import('../../tiles');
const { pixelAt, pixelsOf, plain, tileOf } = await import('./pixels');

const access = { campaignId: id(80), keys: {} as CampaignKeys, identity: {} as Identity };
const size = { width: 1536, height: 1024 };
const shift = { x: 5, y: 9 };
const box = (x: number, y: number, right: number, bottom: number) => ({ kind: 'box', from: { x, y }, to: { x: right, y: bottom } }) as const;
const places = [{ id: id(1), nodeId: id(11), x: 100, y: 100 }, { id: id(2), nodeId: id(12), x: 1400, y: 900 }];

/** The locked tiles of the map, file by file */
const picture = await Promise.all(packPlan(size).map((tiles) => Promise.all(tiles.map(async (tile) => lockTile(await tileKey(new Uint8Array(32).fill(1), tile), tile, plain(tileOf(10 * (1 + tile.x + 3 * tile.y))))))));

async function foggedMap(more: Partial<MapPayload> = {}, revision = 1) {
  const files = picture.map((locked, index) => {
    server.files.set(path(100 + index), new Uint8Array(Buffer.concat(locked)));
    return { path: path(100 + index), lengths: locked.map(({ length }) => length) };
  });
  const payload = { v: 1, title: 'Smugglers’ cellar', folder: '', placeId: null, picture: { ...size, key: key(1), files }, grid: null, cell: null, north: 0, links: [], places, fog: { key: key(5), sheet: id(75), shift, look: 'clouds' }, ...more };
  const open = { id: id(70), map: { payload, handle: { id: id(70), visibility: 'gm', revision }, rekeyRequired: false } } as unknown as Parameters<typeof liftFog>[1];
  if (!isFogged(open)) throw new Error('no fog');
  server.newest = open;
  return open;
}
type Map = Awaited<ReturnType<typeof foggedMap>>;

/** Everything a player of the group can make of what the server gives them */
async function asPlayer(view: string) {
  const [state, head] = [server.views.get(view), server.heads.get(view)];
  const payload = state && head && (await openView(head.payload.keys, access.campaignId, view, state));
  if (!payload || !head) return null;
  const tiles: Record<string, ReturnType<typeof pixelsOf>> = {};
  for (const file of payload.files) {
    let at = 0;
    for (const { length, ...tile } of file.tiles) {
      const picture = await openTile(await tileKey(Buffer.from(head.payload.keys[file.key - head.payload.first], 'base64'), tile), tile, server.files.get(file.path)?.slice(at, at + length) ?? new Uint8Array());
      if (!picture) throw new Error('locked');
      tiles[tileName(tile)] = pixelsOf(picture);
      at += length;
    }
  }
  return { payload, tiles };
}
const at = (x: number, y: number) => tileName({ level: 0, x: x + shift.x, y: y + shift.y });
/** The same picture uploaded again */
const renamed = (files: readonly { path: string; lengths: number[] }[]) =>
  files.map(({ path: name, lengths }, index) => {
    server.files.set(path(200 + index), server.files.get(name) ?? new Uint8Array());
    return { path: path(200 + index), lengths };
  });
/** Steps until players have all of it */
async function storeAll(map: Map, group: string, wanted: ReturnType<typeof coveredMask>) {
  let [before] = (await loadGroupFogs(access, map)).fogs.filter((fog) => fog.group === group);
  do [before] = await storeFogs(access, map, [{ group, before: before ?? null, wanted }]);
  while (before.behind);
  return before;
}

describe('fog in the browser of a DM', () => {
  beforeEach(() => {
    for (const map of [server.files, server.heads, server.fogs, server.views]) map.clear();
    Object.assign(server, { takenBack: [], saved: [], lifted: [], loads: [], members: [], refuse: null, room: Infinity, stuck: [] });
  });

  it('gives a group what was uncovered: pixels, places and the title of the map', async () => {
    const map = await foggedMap();
    const fog = await storeAll(map, 'p:x', withShape(coveredMask(size), box(0, 0, 400, 400), true));
    const seen = await asPlayer(fog.view);
    expect(Object.keys(seen?.tiles ?? {})).toEqual([at(0, 0)]);
    expect(pixelAt(seen?.tiles[at(0, 0)] ?? tileOf(0), 200, 200)).toEqual([10, 100, 200, 255]);
    expect(pixelAt(seen?.tiles[at(0, 0)] ?? tileOf(0), 450, 200)).toEqual([0, 0, 0, 0]);
    expect(seen?.payload).toMatchObject({ title: 'Smugglers’ cellar', look: 'clouds', places: [{ id: id(1) }] });
    expect(seen?.payload.places).toHaveLength(1);
    // The head stays with DM roles until its players get it
    expect(server.heads.get(fog.view)?.visibility).toBe('gm');
  });

  it('shows the title made for players instead of the map’s', async () => {
    const map = await foggedMap({ fog: { key: key(5), sheet: id(75), shift, title: 'A cellar', look: 'parchment' } });
    const fog = await storeAll(map, 'p:x', withShape(coveredMask(size), { kind: 'all' }, true));
    const text = JSON.stringify((await asPlayer(fog.view))?.payload);
    expect(text).toContain('A cellar');
    expect(text).not.toContain('Smugglers');
  });

  it('takes the file of a tile out of force when a part is covered again', async () => {
    const map = await foggedMap();
    const first = await storeAll(map, 'p:x', withShape(coveredMask(size), box(0, 0, 1000, 400), true));
    const old = server.views.get(first.view)?.files ?? [];
    await storeAll(map, 'p:x', withShape(coveredMask(size), box(0, 0, 400, 400), true));
    const seen = await asPlayer(first.view);
    expect(Object.keys(seen?.tiles ?? {})).toEqual([at(0, 0)]);
    expect(server.views.get(first.view)?.files.some((file) => old.includes(file))).toBe(false);
  });

  it('leaves nothing for players when all is covered again', async () => {
    const map = await foggedMap();
    const fog = await storeAll(map, 'p:x', withShape(coveredMask(size), box(0, 0, 400, 400), true));
    await storeAll(map, 'p:x', coveredMask(size));
    expect(server.views.has(fog.view)).toBe(false);
  });

  it('stores a stroke too thin to show without telling players', async () => {
    const map = await foggedMap();
    await storeAll(map, 'p:x', withShape(coveredMask(size), { kind: 'brush', points: [{ x: 700, y: 700 }], radius: 10 }, true));
    expect([server.fogs.size, server.views.size]).toEqual([1, 0]);
  });

  it('comes back when the page is opened again, and says which fog it can’t open', async () => {
    const map = await foggedMap();
    const wanted = withShape(coveredMask(size), box(0, 0, 400, 400), true);
    const fog = await storeAll(map, 'p:x', wanted);
    server.fogs.set(id(60), { group: 'c:y', revision: 1, iv: Buffer.alloc(12).toString('base64'), ciphertext: Buffer.alloc(1024).toString('base64') });
    const { fogs, locked } = await loadGroupFogs(access, map);
    expect(fogs).toMatchObject([{ view: fog.view, group: 'p:x', revision: fog.revision, behind: false }]);
    expect(fogs[0].wanted).toEqual(wanted);
    expect(fogs[0].fog).toEqual(fog.fog);
    expect(locked).toEqual(['c:y']);
  });

  it('makes the view anew for a new picture, and from the old keys’ files nothing', async () => {
    const map = await foggedMap();
    const wanted = withShape(coveredMask(size), box(0, 0, 400, 400), true);
    const fog = await storeAll(map, 'p:x', wanted);
    const old = server.views.get(fog.view)?.files ?? [];
    const { payload } = map.map;
    const next = await foggedMap({ picture: { ...payload.picture, files: renamed(payload.picture.files) } });
    const [loaded] = (await loadGroupFogs(access, next)).fogs;
    expect(loaded.behind).toBe(true);
    const [made] = await storeFogs(access, next, [{ group: 'p:x', before: loaded, wanted }]);
    expect(made.behind).toBe(false);
    expect(server.views.get(fog.view)?.files.some((file) => old.includes(file))).toBe(false);
  });

  it('takes files and new heads back when the server refuses', async () => {
    const map = await foggedMap();
    server.refuse = new FogRequestError(409, '');
    const change = { group: 'p:x', before: null, wanted: withShape(coveredMask(size), box(0, 0, 400, 400), true) };
    const err: unknown = await storeFogs(access, map, [change]).catch((failure: unknown) => failure);
    expect(isFogConflict(err)).toBe(true);
    expect([server.takenBack.length, server.heads.size]).toEqual([1, 0]);
    // Without a clear answer the save may stand, and with it its head
    server.refuse = new FogRequestError(502, '');
    await expect(storeFogs(access, map, [change])).rejects.toThrow();
    expect(server.heads.size).toBe(1);
  });

  it('tells players a new title without making pictures', async () => {
    const map = await foggedMap();
    const before = await storeAll(map, 'p:x', withShape(coveredMask(size), box(0, 0, 400, 400), true));
    const files = server.files.size;
    const next = await foggedMap({ title: 'Old cellar' });
    await storeFogs(access, next, [{ group: 'p:x', before, wanted: before.wanted, told: true }]);
    expect((await asPlayer(before.view))?.payload.title).toBe('Old cellar');
    expect(server.files.size).toBe(files);
  });
});

describe('a campaign without room for more pictures', () => {
  beforeEach(() => {
    for (const map of [server.files, server.heads, server.fogs, server.views]) map.clear();
    Object.assign(server, { takenBack: [], saved: [], loads: [], members: [], refuse: null, room: Infinity, stuck: [] });
  });
  const all = withShape(coveredMask(size), { kind: 'all' }, true);
  const spot = box(600, 100, 700, 200);

  it('still covers at once, with whole tiles, and gives the rest back when there is room', async () => {
    const map = await foggedMap();
    const before = await storeAll(map, 'p:x', all);
    const old = server.views.get(before.view)?.files ?? [];
    server.room = 0;
    const wanted = withShape(all, spot, false);
    const [covered] = await storeFogs(access, map, [{ group: 'p:x', before, wanted }]);
    expect(covered.behind).toBe(true);
    expect(covered.wanted).toEqual(wanted);
    expect((await asPlayer(before.view))?.tiles[at(1, 0)]).toBeUndefined();
    // No file with the covered spot is left, also not one of a coarser level
    const left = server.views.get(before.view)?.files ?? [];
    expect(left.length).toBeLessThan(old.length);
    // What is still to be uncovered waits and says why
    const failure: unknown = await storeFogs(access, map, [{ group: 'p:x', before: covered, wanted }]).catch((err: unknown) => err);
    expect(isNoRoom(failure)).toBe(true);
    server.room = Infinity;
    const done = await storeAll(map, 'p:x', wanted);
    const seen = await asPlayer(done.view);
    expect(pixelAt(seen?.tiles[at(1, 0)] ?? tileOf(0), 400, 400)[3]).toBe(255);
    expect(pixelAt(seen?.tiles[at(1, 0)] ?? tileOf(0), 130, 150)[3]).toBe(0);
    // The coarser tiles are there again
    expect(Object.keys(seen?.tiles ?? {}).some((name) => name.startsWith('1/'))).toBe(true);
  });

  it('covers for one group although another waits for pictures', async () => {
    const map = await foggedMap();
    const one = await storeAll(map, 'p:x', all);
    const two = await storeAll(map, 'p:y', withShape(coveredMask(size), box(0, 0, 400, 400), true));
    server.room = 0;
    const [x, y] = await storeFogs(access, map, [{ group: 'p:x', before: one, wanted: withShape(all, spot, false) }, { group: 'p:y', before: two, wanted: all }]);
    expect((await asPlayer(x.view))?.tiles[at(1, 0)]).toBeUndefined();
    expect([y.behind, y.wanted.open.every(Boolean), Object.keys((await asPlayer(y.view))?.tiles ?? {})]).toEqual([true, true, [at(0, 0)]]);
  });

  it('covers on the old picture while the new one has no room, and leaves nothing of a group’s half sent files', async () => {
    const before = await storeAll(await foggedMap(), 'p:x', all);
    const { payload } = (await foggedMap()).map;
    const next = await foggedMap({ picture: { ...payload.picture, files: renamed(payload.picture.files) } });
    server.room = 1;
    const [covered] = await storeFogs(access, next, [{ group: 'p:x', before, wanted: withShape(all, spot, false) }]);
    expect(covered.fog.picture).toBe(before.fog.picture);
    expect((await asPlayer(before.view))?.tiles[at(1, 0)]).toBeUndefined();
    const inForce = new Set(server.views.get(before.view)?.files);
    expect(server.takenBack.some((file) => inForce.has(file))).toBe(false);
  });
});

describe('views in line with their map', () => {
  beforeEach(() => {
    for (const map of [server.files, server.heads, server.fogs, server.views]) map.clear();
    Object.assign(server, { takenBack: [], saved: [], loads: [], members: [], refuse: null, room: Infinity, stuck: [] });
  });
  const all = withShape(coveredMask(size), { kind: 'all' }, true);

  it('lose a place that was hidden, and are written only when something differs', async () => {
    const { view } = await storeAll(await foggedMap(), 'p:x', all);
    const checked = newMemory();
    server.maps = [await foggedMap()];
    const before = server.revisions;
    await refreshViews(access, checked, 0);
    expect(server.revisions).toBe(before);
    server.maps = [await foggedMap({ places: [places[0]] }, 2)];
    await refreshViews(access, checked, 0);
    expect((await asPlayer(view))?.payload.places).toMatchObject([{ id: id(1) }]);
    expect(server.revisions).toBe(before + 1);
    await refreshViews(access, checked, 0);
    expect(server.revisions).toBe(before + 1);
  });

  it('keep what a DM still wants to uncover', async () => {
    const map = await foggedMap();
    const { view } = await storeAll(map, 'p:x', withShape(coveredMask(size), box(0, 0, 400, 400), true));
    const [fog] = (await loadGroupFogs(access, map)).fogs;
    server.maps = [await foggedMap({ title: 'Old cellar' }, 2)];
    await refreshViews(access, newMemory(), 0);
    expect((await asPlayer(view))?.payload.title).toBe('Old cellar');
    expect((await loadGroupFogs(access, map)).fogs[0].wanted).toEqual(fog.wanted);
  });
});

describe('a map that changes while pictures are made', () => {
  beforeEach(() => {
    for (const map of [server.files, server.heads, server.fogs, server.views]) map.clear();
    Object.assign(server, { takenBack: [], saved: [], loads: [], members: [], refuse: null, room: Infinity, stuck: [], during: [] });
  });
  const all = withShape(coveredMask(size), { kind: 'all' }, true);
  const seenPlaces = async (view: string) => (await asPlayer(view))?.payload.places.map((place) => place.id);
  /** The map gets a new picture; `change` is what else is new */
  async function anew(more: Partial<MapPayload>, revision: number) {
    const { payload } = (await foggedMap()).map;
    return foggedMap({ picture: { ...payload.picture, files: renamed(payload.picture.files) }, ...more }, revision);
  }

  it('hides a place from every group before the next pictures', async () => {
    const [one, two] = [await storeAll(await foggedMap(), 'p:x', all), await storeAll(await foggedMap(), 'p:y', all)];
    server.maps = [await anew({}, 2)];
    let between: unknown;
    server.during = [
      async () => void (server.maps = [await anew({ places: [places[0]] }, 3)]),
      async () => void (between = await Promise.all([one, two].map(({ view }) => seenPlaces(view)))),
    ];
    await refreshViews(access, newMemory(), 0);
    // The first group's pictures came with the places of then, and the second lost the place before its own were made
    expect(between).toEqual([[id(1)], [id(1)]]);
    const [map] = server.maps as Map[];
    expect((await loadGroupFogs(access, map)).fogs.map(({ behind }) => behind)).toEqual([false, false]);
  });

  it('never brings back a place that another browser took away meanwhile', async () => {
    const { view } = await storeAll(await foggedMap(), 'p:x', all);
    server.maps = [await anew({}, 2)];
    server.during = [
      async () => {
        // The other browser has the new map, and tells players before this one is done
        const map = await anew({ places: [places[0]] }, 3);
        const [before] = (await loadGroupFogs(access, map)).fogs;
        await storeFogs(access, map, [{ group: 'p:x', before, wanted: before.fog.wanted, told: true, still: true }]);
      },
    ];
    const told: unknown[] = [];
    server.during.push(async () => void told.push(await seenPlaces(view)));
    // This page hears of the change late: its list of maps stays the old one
    await refreshViews(access, newMemory(), 0);
    expect(told).toEqual([[id(1)]]);
    expect(await seenPlaces(view)).toEqual([id(1)]);
  });

  describe('for longer', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
      return () => void vi.useRealTimers();
    });
    /** Time goes by while pictures are made, until `done`; sealing takes as long as the computer is busy, so only the limit of the whole test ends it */
    async function until(done: () => Promise<boolean>) {
      while (!(await done())) {
        await vi.advanceTimersByTimeAsync(100);
        await new Promise((resolve) => setImmediate(resolve));
      }
      return true;
    }

    it('hides a place and locks out who left before the pictures are done, and makes them only once', async () => {
      server.members = ['anna', 'ben'];
      const [one, two] = [await storeAll(await foggedMap(), 'p:x', all), await storeAll(await foggedMap(), 'p:y', all)];
      await reconcileViewAudiences(access);
      server.maps = [await anew({}, 2)];
      const old = server.views.get(one.view)?.files;
      let made = 0;
      const inTime: boolean[] = [];
      server.during = [
        async () => {
          made += 1;
          server.maps = [await anew({ places: [places[0]] }, 3)];
          server.members = ['anna'];
          const hidden = async (view: string) => (await seenPlaces(view))?.join() === id(1) && server.heads.get(view)?.holders.join() === 'anna';
          inTime.push(await until(async () => (await hidden(one.view)) && (await hidden(two.view))));
          // Still the old pictures
          expect(server.views.get(one.view)?.files).toEqual(old);
        },
        async () => void (made += 1),
        async () => void (made += 1),
      ];
      await refreshViews(access, newMemory(), 0);
      expect([inTime, made, server.takenBack]).toEqual([[true], 2, []]);
      const { fogs } = await loadGroupFogs(access, (server.maps as Map[])[0]);
      expect(fogs.map(({ behind }) => behind)).toEqual([false, false]);
      for (const { view } of [one, two]) {
        expect(await seenPlaces(view)).toEqual([id(1)]);
        expect(server.heads.get(view)?.payload.keys).toHaveLength(2);
      }
    });

    it('does not go on over what another DM drew meanwhile', async () => {
      const first = await storeAll(await foggedMap(), 'p:x', all);
      const map = await anew({}, 2);
      server.maps = [map];
      const wanted = withShape(all, box(600, 100, 700, 200), false);
      server.during = [
        async () => {
          const [before] = (await loadGroupFogs(access, map)).fogs;
          await storeFogs(access, map, [{ group: 'p:x', before, wanted }]);
          await vi.advanceTimersByTimeAsync(2_000);
          for (let turn = 0; turn < 50; turn += 1) await new Promise((resolve) => setImmediate(resolve));
        },
      ];
      await refreshViews(access, newMemory(), 0);
      const [fog] = (await loadGroupFogs(access, map)).fogs;
      expect([fog.view, fog.behind, fog.revision]).toEqual([first.view, false, 2]);
      expect(fog.wanted).toEqual(wanted);
      expect(pixelAt((await asPlayer(fog.view))?.tiles[at(1, 0)] ?? tileOf(0), 130, 150)[3]).toBe(0);
    });
  });

  it('gives a stroke the places of now, and starts over for another picture', async () => {
    const map = await foggedMap();
    server.during = [async () => void (await foggedMap({ places: [places[0]] }, 2))];
    const [fog] = await storeFogs(access, map, [{ group: 'p:x', before: null, wanted: all }]);
    expect(await seenPlaces(fog.view)).toEqual([id(1)]);
    const files = server.views.get(fog.view)?.files;
    server.during = [async () => void (await anew({}, 3))];
    const failure: unknown = await storeFogs(access, map, [{ group: 'p:x', before: fog, wanted: withShape(all, box(600, 100, 700, 200), false) }]).catch((err: unknown) => err);
    expect(isFogConflict(failure)).toBe(true);
    expect(server.views.get(fog.view)?.files).toEqual(files);
    expect(server.takenBack.length).toBeGreaterThan(0);
  });
});

describe('views when something fails', () => {
  beforeEach(() => {
    for (const map of [server.files, server.heads, server.fogs, server.views]) map.clear();
    Object.assign(server, { takenBack: [], saved: [], loads: [], members: [], refuse: null, room: Infinity, stuck: [] });
  });
  const all = withShape(coveredMask(size), { kind: 'all' }, true);

  it('lose a hidden place at once although the new picture has no room, and don’t make pictures at every signal', async () => {
    const [{ view }, other] = [await storeAll(await foggedMap(), 'p:x', all), await storeAll(await foggedMap(), 'p:y', all)];
    const { payload } = (await foggedMap()).map;
    const map = await foggedMap({ places: [places[0]], picture: { ...payload.picture, files: renamed(payload.picture.files) } }, 2);
    server.maps = [map];
    server.room = 0;
    const memory = newMemory();
    const failure: unknown = await refreshViews(access, memory, 0).catch((err: unknown) => err);
    expect((failure as AggregateError).errors.every(isNoRoom)).toBe(true);
    for (const one of [view, other.view]) expect((await asPlayer(one))?.payload.places).toMatchObject([{ id: id(1) }]);
    server.loads = [];
    await refreshViews(access, memory, 1000);
    expect(server.loads).toEqual([]);
    server.room = Infinity;
    await refreshViews(access, memory, 600_000);
    expect((await loadGroupFogs(access, map)).fogs.map(({ behind }) => behind)).toEqual([false, false]);
  });

  it('ask once for many maps, and tell all of them', async () => {
    const maps = [];
    for (let n = 0; n < 6; n += 1) {
      const map = { ...(await foggedMap()), id: id(200 + n) };
      const { view } = await storeAll(map, `p:${n}`, all);
      server.mapOf.set(view, map.id);
      maps.push({ view, map: { ...(await foggedMap({ places: [places[0]] }, 2)), id: map.id } });
    }
    server.maps = maps.map(({ map }) => map);
    const memory = newMemory();
    server.asked = [];
    await refreshViews(access, memory, 0);
    expect(server.asked).toEqual(['list', 'fogs', 'views']);
    for (const { view } of maps) expect((await asPlayer(view))?.payload.places).toMatchObject([{ id: id(1) }]);
    // Once to see that all are in line, then only the list
    await refreshViews(access, memory, 0);
    server.asked = [];
    await refreshViews(access, memory, 0);
    expect(server.asked).toEqual(['list']);
    server.mapOf.clear();
  });

  it('go on with the other maps', async () => {
    const { view } = await storeAll(await foggedMap(), 'p:x', all);
    const next = await foggedMap({ places: [places[0]] }, 2);
    // Its fogs can't be loaded: the state of the first map is broken in itself
    const broken = { ...next, map: { ...next.map, payload: { ...next.map.payload, picture: null } } };
    server.maps = [broken, next];
    await expect(refreshViews(access, newMemory(), 0)).rejects.toThrow(AggregateError);
    expect((await asPlayer(view))?.payload.places).toMatchObject([{ id: id(1) }]);
  });

  it('lock out whoever left the other groups', async () => {
    server.members = ['anna', 'ben'];
    const [one, two] = [await storeAll(await foggedMap(), 'p:x', all), await storeAll(await foggedMap(), 'p:y', all)];
    await reconcileViewAudiences(access);
    server.members = ['anna'];
    server.stuck = [one.view];
    await expect(reconcileViewAudiences(access)).rejects.toThrow(AggregateError);
    expect(server.heads.get(two.view)?.holders).toEqual(['anna']);
  });
});

describe('who gets the keys of a view', () => {
  beforeEach(() => {
    for (const map of [server.files, server.heads, server.fogs, server.views]) map.clear();
    Object.assign(server, { takenBack: [], saved: [], members: ['anna', 'ben'], refuse: null, room: Infinity, stuck: [] });
  });

  it('are the players of the group once something was uncovered', async () => {
    const map = await foggedMap();
    const thin = await storeAll(map, 'p:x', withShape(coveredMask(size), { kind: 'brush', points: [{ x: 700, y: 700 }], radius: 10 }, true));
    await reconcileViewAudiences(access);
    expect(server.heads.get(thin.view)?.visibility).toBe('gm');
    await storeAll(map, 'p:x', withShape(coveredMask(size), box(0, 0, 400, 400), true));
    await reconcileViewAudiences(access);
    expect(server.heads.get(thin.view)).toMatchObject({ visibility: 'selected', holders: ['anna', 'ben'] });
    server.saved = [];
    await reconcileViewAudiences(access);
    expect(server.saved).toEqual([]);
  });

  it('get a new key only when somebody left, and the next pictures use it', async () => {
    const map = await foggedMap();
    const { view } = await storeAll(map, 'p:x', withShape(coveredMask(size), box(0, 0, 400, 400), true));
    await reconcileViewAudiences(access);
    server.members = ['anna', 'ben', 'cleo'];
    await reconcileViewAudiences(access);
    expect(server.heads.get(view)?.payload.keys).toHaveLength(1);
    server.members = ['anna'];
    await reconcileViewAudiences(access);
    expect(server.heads.get(view)?.payload.keys).toHaveLength(2);
    await storeAll(map, 'p:x', withShape(coveredMask(size), box(0, 0, 1000, 400), true));
    const seen = await asPlayer(view);
    expect(Object.keys(seen?.tiles ?? {}).sort()).toEqual([at(0, 0), at(1, 0)].sort());
    expect(seen?.payload.files.some((file) => file.key === 1)).toBe(true);
  });
});

describe('a view that is empty again, and one many left', () => {
  beforeEach(() => {
    for (const map of [server.files, server.heads, server.fogs, server.views]) map.clear();
    Object.assign(server, { takenBack: [], saved: [], members: ['anna', 'ben'], refuse: null, room: Infinity, stuck: [] });
  });

  it('tells nobody new that there is a map, but still locks out', async () => {
    const map = await foggedMap();
    const { view } = await storeAll(map, 'p:x', withShape(coveredMask(size), box(0, 0, 400, 400), true));
    await reconcileViewAudiences(access);
    await storeAll(map, 'p:x', coveredMask(size));
    server.members = ['anna', 'ben', 'cleo'];
    await reconcileViewAudiences(access);
    expect(server.heads.get(view)?.holders).toEqual(['anna', 'ben']);
    server.members = ['anna', 'cleo'];
    await reconcileViewAudiences(access);
    expect(server.heads.get(view)?.holders).toEqual(['anna']);
    server.members = ['cleo'];
    await reconcileViewAudiences(access);
    expect(server.heads.get(view)).toMatchObject({ visibility: 'gm', holders: [] });
  });

  it('opens and locks out after any number of departures', async () => {
    const map = await foggedMap();
    let fog = await storeAll(map, 'p:x', withShape(coveredMask(size), box(0, 0, 400, 400), true));
    const { view } = fog;
    for (let turn = 0; turn < 130; turn += 1) {
      server.members = turn % 2 === 0 ? ['anna', 'ben'] : ['anna'];
      await reconcileViewAudiences(access);
      // Now and then something is uncovered, elsewhere than before
      if (turn % 40 === 39) fog = await storeAll(map, 'p:x', withShape(fog.wanted, box(1100, 600, 1200 + turn * 2, 1000), true));
      if (turn % 40 === 39) expect(Object.keys((await asPlayer(view))?.tiles ?? {}).length).toBeGreaterThan(1);
    }
    expect(server.heads.get(view)?.payload.first).toBeGreaterThan(0);
    expect(server.heads.get(view)?.payload.keys.length).toBeLessThan(100);
  });
});

describe('the fog of a map', () => {
  beforeEach(() => void Object.assign(server, { saved: [], lifted: [] }));

  it('takes the audience away with switching on, and gives one back with lifting', async () => {
    const { fog, ...plainMap } = (await foggedMap()).map.payload;
    const open = { ...(await foggedMap()), map: { payload: { ...plainMap, audience: 'p:x' }, handle: { id: id(70), visibility: 'selected' }, rekeyRequired: false } } as unknown as Parameters<typeof switchFogOn>[1];
    await switchFogOn(access, open, { title: '', look: 'clouds' });
    const [{ payload, visibility }] = server.saved as { payload: MapPayload; visibility: string }[];
    expect([visibility, payload.audience, payload.fog?.look, payload.fog?.title]).toEqual(['gm', undefined, 'clouds', undefined]);
    expect(payload.fog?.key).not.toBe(fog.key);
    await liftFog(access, await foggedMap(), { shownTo: 'party' });
    expect(server.lifted).toMatchObject([{ mapId: id(70), content: { visibility: 'party', rekey: true } }]);
    expect(JSON.stringify(server.lifted)).not.toContain(key(5));
  });

  it('keeps its key and shift when title or look change', async () => {
    const map = await foggedMap();
    await changeFog(access, map, { title: 'A cellar', look: 'parchment' });
    expect(server.saved).toMatchObject([{ visibility: 'gm', payload: { fog: { key: key(5), sheet: id(75), shift, title: 'A cellar', look: 'parchment' } } }]);
  });
});
