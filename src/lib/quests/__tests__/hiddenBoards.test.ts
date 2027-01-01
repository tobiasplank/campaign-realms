/**
 * The place of a notice board that players must not see (boardPlace.ts,
 * storeBoard, reconcileBoardPlaces), against a small server in memory that
 * checks versions like the real one; also for a board in a shop.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

interface Row {
  id: string;
  kind: string;
  visibility: string;
  revision: number;
  payload: Record<string, unknown>;
  closed?: boolean;
  /** Stored by another browser since this page loaded the rows */
  late?: boolean;
}

const { server, RequestError } = vi.hoisted(() => ({
  server: { rows: [] as Row[], writes: [] as string[], fail: null as null | ((kind: string) => unknown), gate: null as null | ((kind: string) => Promise<void>) },
  RequestError: class extends Error {
    readonly status: number;
    constructor(status: number) {
      super('');
      this.status = status;
    }
  },
}));

vi.mock('../../campaignContent/client', () => {
  const outline = async () => server.rows.map(({ id, kind, visibility }) => ({ id, kind, visibility, rekeyRequired: false }));
  return {
    checkDeletable: async () => undefined,
    ContentRequestError: RequestError,
    fetchContentOutline: outline,
    requestContentOutline: outline,
    fetchCampaignContent: async (_campaign: string, kinds: string[]) => server.rows.filter((row) => kinds.includes(row.kind) && !row.late).map((row) => ({ ...row, grants: [] })),
    openCampaignContent: async (kinds: Record<string, (value: unknown) => { ok: boolean; value?: unknown }>, row: Row) => {
      if (row.closed) return { ok: false, reason: 'no-key' };
      const parsed = kinds[row.kind](row.payload);
      return parsed.ok ? { ok: true, value: { kind: row.kind, payload: parsed.value }, handle: { id: row.id, revision: row.revision, visibility: row.visibility } } : { ok: false, reason: 'damaged' };
    },
    saveCampaignContent: async (_kinds: unknown, input: { kind: string; visibility: string; payload: Record<string, unknown>; id?: string; previous?: { id: string; revision: number } }) => {
      await server.gate?.(input.kind);
      const id = input.previous?.id ?? input.id!;
      const known = server.rows.find((row) => row.id === id);
      if ((known?.revision ?? 0) !== (input.previous?.revision ?? 0)) throw new RequestError(409);
      const problem = server.fail?.(input.kind);
      if (problem) throw problem;
      server.writes.push(input.kind);
      const row = { id, kind: input.kind, visibility: input.visibility, revision: (known?.revision ?? 0) + 1, payload: input.payload };
      server.rows = [...server.rows.filter((other) => other.id !== id), row];
      return { id, revision: row.revision };
    },
    deleteCampaignContent: async (_campaign: string, id: string) => void (server.rows = server.rows.filter((row) => row.id !== id)),
  };
});
vi.mock('../../campaignContent/library', () => ({ saveWithRetry: (work: () => Promise<unknown>) => work(), loadCampaignLibrary: async () => null }));
vi.mock('../../api/request', () => ({ apiFetch: async () => ({ ok: true }) }));

vi.mock('../../wiki/store', async (original) => ({ ...(await original<typeof import('../../wiki/store')>()), fetchWikiRecipients: async () => ({ characters: [], memberships: [], publicKeys: [] }) }));

import type { CampaignKeys } from '../../campaign/keys';
import type { Identity } from '../../crypto/identity';
import { HIDDEN_LINK } from '../../world/links';
import { emptyReward } from '../quest';
import { reconcileShopLinks } from '../../shops';
import { emptyShop, emptyShopSecret } from '../../shops/shop';
import type { WikiRecipients } from '../../wiki/store';
import { parseBoardPlace } from '../boardPlace';
import { deleteBoard, loadPlaces, reconcileBoardPlaces, reconcilePlaces, saveBoard, type OpenBoard } from '../places';

const id = (n: number) => `01900000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [TOWN, LAIR, BOARD, SHOP, SECRET] = [1, 2, 3, 4, 5].map(id);
const keys = { keys: { dm: { key: new Uint8Array(32).fill(1), version: 1 } } } as unknown as CampaignKeys;
const me = {} as Identity;
const nobody = { characters: [], memberships: [], publicKeys: [] } as unknown as WikiRecipients;

const put = (rowId: string, kind: string, visibility: string, payload: object = {}) => server.rows.push({ id: rowId, kind, visibility, revision: 1, payload: { ...payload } });
const row = (rowId: string) => server.rows.find((item) => item.id === rowId)!;
const placeRows = () => server.rows.filter((item) => item.kind === 'quest_secret');
/** Everything the server hands to players, as their browsers decrypt it */
const playersReceive = () => JSON.stringify(server.rows.filter((item) => item.visibility !== 'gm').map((item) => item.payload));
const hung = (worldId: string | null) => put(BOARD, 'quest_board', 'party', { v: 1, name: 'Old oak', worldId, show: 'always' });
const load = async (): Promise<OpenBoard> => (await loadPlaces('c', keys, me)).boards[0];
const save = (worldId: string | null, previous: OpenBoard | null) => saveBoard('c', { v: 1, name: 'Old oak', worldId, show: 'always' }, undefined, previous, () => 'gm', nobody, keys, me, BOARD);
const reconcile = () => reconcileBoardPlaces('c', keys, me);

beforeEach(() => {
  Object.assign(server, { rows: [], writes: [], fail: null, gate: null });
  put(TOWN, 'world', 'party');
  put(LAIR, 'world', 'gm');
});

describe('saving a board at a hidden place', () => {
  it('keeps the place in a row for DM roles, stored first', async () => {
    await save(LAIR, null);
    expect(server.writes).toEqual(['quest_secret', 'quest_board']);
    expect(placeRows()[0].visibility).toBe('gm');
    expect(playersReceive()).not.toContain(LAIR);
    expect((await load()).payload.worldId).toBe(LAIR);
    expect(row(BOARD).payload.worldId).toBe(HIDDEN_LINK);
  });

  it('empties the row when the board moves to an open place or has none any more', async () => {
    for (const next of [TOWN, null]) {
      server.rows = server.rows.filter((item) => item.kind === 'world');
      await save(LAIR, null);
      await save(next, await load());
      expect((await load()).payload.worldId).toBe(next);
      expect(row(BOARD).payload.worldId).toBe(next);
      expect(placeRows()).toHaveLength(1);
      expect(placeRows()[0].payload).not.toHaveProperty('worldId');
    }
  });

  it('takes the place back when the server refuses the board', async () => {
    hung(TOWN);
    const mine = await load();
    row(BOARD).revision = 2;
    await expect(save(LAIR, mine)).rejects.toMatchObject({ status: 409 });
    expect(placeRows()[0].payload).not.toHaveProperty('worldId');
    expect((await load()).payload.worldId).toBe(TOWN);
  });

  it('goes with the board', async () => {
    await save(LAIR, null);
    await deleteBoard('c', await load(), [], keys, me);
    expect(server.rows.map((item) => item.kind)).toEqual(['world', 'world']);
  });
});

describe('bringing boards in line', () => {
  it('follows a place that becomes hidden and is opened up again', async () => {
    hung(TOWN);
    expect(await reconcile()).toEqual({ stored: 0, failed: [] });
    row(TOWN).visibility = 'gm';
    expect(await reconcile()).toEqual({ stored: 1, failed: [] });
    expect(playersReceive()).not.toContain(TOWN);
    expect((await load()).payload.worldId).toBe(TOWN);
    server.writes.length = 0;
    expect((await reconcile()).stored).toBe(0);
    row(TOWN).visibility = 'party';
    expect((await reconcile()).stored).toBe(1);
    // The board names it before the row lets go
    expect(server.writes).toEqual(['quest_board', 'quest_secret']);
    expect(row(BOARD).payload.worldId).toBe(TOWN);
  });

  it('says that there is a hidden place on boards an earlier release left without one', async () => {
    hung(null);
    put(SECRET, 'quest_secret', 'gm', { v: 1, boardId: BOARD, worldId: LAIR });
    expect((await reconcile()).stored).toBe(1);
    expect([row(BOARD).payload.worldId, (await load()).payload.worldId]).toEqual([HIDDEN_LINK, LAIR]);
    expect((await reconcile()).stored).toBe(0);
  });

  it('never tells the hidden place of the shop it hangs in', async () => {
    put(SHOP, 'shop', 'party', { ...emptyShop('Forge'), worldId: LAIR });
    put(SECRET, 'shop_secret', 'gm', { ...emptyShopSecret(SHOP), boards: [BOARD] });
    hung(null);
    // The order of the automat
    for (let run = 0; run < 2; run++) {
      await reconcileShopLinks('c', keys, me);
      await reconcileBoardPlaces('c', keys, me);
      await reconcilePlaces('c', keys, me);
    }
    expect(playersReceive()).not.toContain(LAIR);
    expect(row(BOARD).payload.shopId).toBe(SHOP);
    expect((await load()).payload.worldId).toBe(LAIR);
    server.writes.length = 0;
    await reconcilePlaces('c', keys, me);
    expect(server.writes).toEqual([]);
  });

  it('takes no board or shop from its readers while the row of its place can not be read', async () => {
    const audience = `c:${SHOP}`;
    put(BOARD, 'quest_board', 'selected', { v: 1, name: 'Old oak', worldId: HIDDEN_LINK, show: 'place', audience });
    put(SHOP, 'shop', 'selected', { ...emptyShop('Forge'), worldId: HIDDEN_LINK, show: 'place', audience });
    put(id(77), 'quest', 'selected', { v: 1, title: 'The mill', summary: '', text: '', status: 'offered', share: 'party', board: BOARD, place: audience, audience, origin: { worldId: null, text: '' }, contractors: { parties: [], characters: [] }, involved: [], objectives: [], reward: emptyReward(), deadline: null });
    await reconcilePlaces('c', keys, me);
    expect(server.writes).toEqual([]);
    // Nor when a DM role saves the board meanwhile
    const { audience: _audience, ...board } = (await load()).payload;
    await saveBoard('c', { ...board, name: 'Old elm' }, undefined, await load(), () => 'gm', nobody, keys, me);
    expect(row(BOARD).payload).toMatchObject({ name: 'Old elm', worldId: HIDDEN_LINK, audience });
  });

  it('tells which board still names something hidden, and never adds a second row', async () => {
    hung(LAIR);
    server.fail = (kind) => (kind === 'quest_board' ? new RequestError(500) : null);
    expect(await reconcile()).toEqual({ stored: 0, failed: ['Old oak'] });
    server.fail = null;
    placeRows()[0].closed = true;
    server.writes.length = 0;
    expect(await reconcile()).toEqual({ stored: 0, failed: ['Old oak'] });
    expect(server.writes).toEqual([]);
    placeRows()[0].closed = undefined;
    expect(await reconcile()).toEqual({ stored: 1, failed: [] });
    expect(placeRows()).toHaveLength(1);
  });
});

describe('the row of a hidden place', () => {
  it('takes only its own fields', () => {
    expect(parseBoardPlace({ v: 1, boardId: BOARD.toUpperCase(), worldId: LAIR })).toEqual({ v: 1, boardId: BOARD, worldId: LAIR });
    for (const bad of [null, { v: 2, boardId: BOARD }, { v: 1 }, { v: 1, boardId: 'x' }, { v: 1, boardId: BOARD, worldId: null }, { v: 1, boardId: BOARD, name: 'Old oak' }]) expect(parseBoardPlace(bad)).toBeNull();
  });
});

describe('two browsers at once', () => {
  const between = (kind: string, other: () => Promise<unknown>) => {
    server.gate = async (stored) => {
      if (stored !== kind) return;
      server.gate = null;
      await other();
    };
  };

  for (const kind of ['quest_secret', 'quest_board']) {
    it(`lose no place when one runs before the other stores the ${kind}`, async () => {
      hung(TOWN);
      row(TOWN).visibility = 'gm';
      between(kind, reconcile);
      expect((await reconcile()).failed).toEqual([]);
      expect((await load()).payload.worldId).toBe(TOWN);
      expect(playersReceive()).not.toContain(TOWN);
      expect(placeRows()).toHaveLength(1);
    });
  }

  it('lose no place when one saves the board by hand meanwhile', async () => {
    hung(TOWN);
    row(TOWN).visibility = 'gm';
    between('quest_board', async () => save(TOWN, await load()));
    await reconcile();
    expect((await load()).payload.worldId).toBe(TOWN);
  });

  it('lose no place that is opened again while the first still hides it', async () => {
    hung(TOWN);
    row(TOWN).visibility = 'gm';
    between('quest_board', async () => {
      row(TOWN).visibility = 'party';
      await reconcile();
    });
    await reconcile();
    await reconcile();
    expect((await load()).payload.worldId).toBe(TOWN);
    expect(row(BOARD).payload.worldId).toBe(TOWN);
  });

  it('name only what players still receive while it is being hidden', async () => {
    const told: string[][] = [];
    hung(TOWN);
    row(TOWN).visibility = 'gm';
    await reconcileBoardPlaces('c', keys, me, (names) => told.push(names));
    row(TOWN).visibility = 'party';
    await reconcileBoardPlaces('c', keys, me, (names) => told.push(names));
    row(TOWN).visibility = 'gm';
    row(BOARD).visibility = 'gm';
    await reconcileBoardPlaces('c', keys, me, (names) => told.push(names));
    expect(told).toEqual([['Old oak'], [], []]);
  });
});
