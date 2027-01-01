/**
 * The place and merchant of a shop that players must not see (links.ts,
 * storeShop, reconcileShopLinks), against a small server in memory that
 * checks versions like the real one.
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
    // Rows of one step (shop-rows): what stands in them, stored by `storeRows` below
    sealCampaignContent: async (_kinds: unknown, input: { kind: string; visibility: string; payload: Record<string, unknown>; id?: string; previous?: { id: string; revision: number } }) => ({
      body: { kind: input.kind, visibility: input.visibility, payload: input.payload, revision: (input.previous?.revision ?? 0) + 1 },
      handle: { id: input.previous?.id ?? input.id!, revision: (input.previous?.revision ?? 0) + 1 },
    }),
    sealedStored: () => undefined,
    checkDeletable: async () => undefined,
    deleteCampaignContent: async () => undefined,
  };
});
vi.mock('../../campaignContent/library', () => ({ saveWithRetry: (work: () => Promise<unknown>) => work(), loadCampaignLibrary: async () => null }));
/** shop-rows: all rows or none, each only on top of the revision it was read at */
function storeRows(rows: (Omit<Row, 'revision'> & { revision: number })[]): Response {
  if (rows.some((row) => (server.rows.find((other) => other.id === row.id)?.revision ?? 0) !== row.revision - 1)) return Response.json({ success: false }, { status: 409 });
  for (const row of rows) {
    server.writes.push(row.kind);
    server.rows = [...server.rows.filter((other) => other.id !== row.id), row];
  }
  return Response.json({ success: true });
}
vi.mock('../../api/request', () => ({
  apiFetch: async (url: string, init?: RequestInit) => (url.endsWith('/shop-rows') ? storeRows(JSON.parse(String(init?.body)).rows) : Response.json({ success: true })),
}));

import type { CampaignKeys } from '../../campaign/keys';
import type { Identity } from '../../crypto/identity';
import { loadShops, reconcileShopLinks, saveShop, updateShop, type OpenShop } from '..';
import { HIDDEN_LINK } from '../../world/links';
import { emptyShop, emptyShopSecret, type ShopPayload } from '../shop';

const id = (n: number) => `01900000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [TOWN, LAIR, SMITH, SPY, SHOP, SECRET] = [1, 2, 3, 4, 5, 6].map(id);
const keys = { keys: {} } as unknown as CampaignKeys;
const me = {} as Identity;

const put = (rowId: string, kind: string, visibility: string, payload: object = {}) => server.rows.push({ id: rowId, kind, visibility, revision: 1, payload: { ...payload } });
const row = (rowId: string) => server.rows.find((item) => item.id === rowId)!;
const shopWith = (worldId: string | null, merchantId: string | null = null): ShopPayload => ({ ...emptyShop('Forge'), worldId, merchant: { worldId: merchantId, name: '' } });
/** A stored shop, with its secret row as an old release left it */
const stored = (worldId: string | null, merchantId: string | null = null) => {
  put(SHOP, 'shop', 'party', shopWith(worldId, merchantId));
  put(SECRET, 'shop_secret', 'gm', { ...emptyShopSecret(SHOP), cash: 500, notes: 'Owes the guild' });
};
const load = async (): Promise<OpenShop> => (await loadShops('c', keys, me))[0];
const seen = async () => {
  const { payload } = await load();
  return [payload.worldId, payload.merchant.worldId];
};
const save = (previous: OpenShop | null, payload: ShopPayload) => saveShop({ campaignId: 'c', id: SHOP, payload, visibility: 'party', cash: 500, notes: 'Owes the guild', baseStock: [], previous }, { characters: [], memberships: [] } as never, keys, me);
/** Everything players' browsers receive of shops */
const playersReceive = () => JSON.stringify(server.rows.filter((item) => item.visibility !== 'gm').map((item) => item.payload));
const secrets = () => server.rows.filter((item) => item.kind === 'shop_secret');

beforeEach(() => {
  Object.assign(server, { rows: [], writes: [], fail: null, gate: null });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  put(TOWN, 'world', 'party');
  put(LAIR, 'world', 'gm');
  put(SMITH, 'world', 'party');
  put(SPY, 'world', 'gm');
});

/** Place and merchant as players read them */
const shown = () => {
  const { worldId, merchant } = row(SHOP).payload as unknown as ShopPayload;
  return [worldId, merchant.worldId];
};

describe('saving a shop', () => {
  it('names an open place and merchant, and hides those only DM roles read', async () => {
    await save(null, shopWith(TOWN, SPY));
    expect(playersReceive()).toContain(TOWN);
    expect(playersReceive()).not.toContain(SPY);
    expect(await seen()).toEqual([TOWN, SPY]);
    // Players see an unknown person, the same for every hidden one
    expect(shown()).toEqual([TOWN, HIDDEN_LINK]);
    expect(secrets()).toHaveLength(1);
  });

  it('moves a shop into hiding with the secret row first, and out of it with the shop first', async () => {
    stored(TOWN);
    await save(await load(), shopWith(LAIR));
    expect(server.writes).toEqual(['shop_secret', 'shop']);
    expect(playersReceive()).not.toContain(LAIR);
    expect(await seen()).toEqual([LAIR, null]);
    server.writes = [];
    await save(await load(), shopWith(TOWN));
    expect(server.writes).toEqual(['shop', 'shop_secret']);
    expect(await seen()).toEqual([TOWN, null]);
    expect(row(SECRET).payload).not.toHaveProperty('links');
  });

  it('forgets a hidden place the DM removes', async () => {
    await save(null, shopWith(LAIR));
    expect(shown()).toEqual([HIDDEN_LINK, null]);
    await save(await load(), shopWith(null));
    expect(await seen()).toEqual([null, null]);
    expect(shown()).toEqual([null, null]);
  });

  it('gives the hidden links back when somebody else changed the shop', async () => {
    await save(null, shopWith(LAIR));
    const old = await load();
    row(SHOP).revision++;
    await expect(save(old, shopWith(SPY))).rejects.toMatchObject({ status: 409 });
    expect(await seen()).toEqual([LAIR, null]);
  });
});

describe('a change of stock or cash', () => {
  it('leaves hidden links where they are and tells players nothing', async () => {
    await save(null, shopWith(LAIR, SPY));
    await updateShop('c', SHOP, (shop, secret) => ({ shop: { ...shop, open: false }, secret: { ...secret, cash: 400 } }), keys, me);
    expect(playersReceive()).not.toMatch(new RegExp(`${LAIR}|${SPY}`));
    const shop = await load();
    expect([shop.payload.open, shop.payload.worldId, shop.payload.merchant.worldId, shop.secret?.payload.cash]).toEqual([false, LAIR, SPY, 400]);
  });

  it('writes the shop only when something in it changes', async () => {
    await save(null, shopWith(LAIR));
    server.writes = [];
    await updateShop('c', SHOP, (shop, secret) => ({ shop, secret: { ...secret, cash: 400 } }), keys, me);
    expect(server.writes).toEqual(['shop_secret']);
  });
});

describe('stock, cash and links in one step', () => {
  it('sends a place only DM roles read to the secret row', async () => {
    stored(TOWN);
    await updateShop('c', SHOP, (shop, secret) => ({ shop: { ...shop, worldId: LAIR, merchant: { ...shop.merchant, worldId: SPY } }, secret }), keys, me);
    expect(playersReceive()).not.toMatch(new RegExp(`${LAIR}|${SPY}`));
    expect(await seen()).toEqual([LAIR, SPY]);
  });

  it('loses no place while another browser is just hiding it', async () => {
    stored(TOWN);
    row(TOWN).visibility = 'gm';
    server.gate = async (kind) => {
      if (kind !== 'shop') return;
      server.gate = null;
      // The other browser has put the place into the secret row, the shop still names it
      await updateShop('c', SHOP, (shop, secret) => ({ shop, secret: { ...secret, cash: 400 } }), keys, me);
    };
    await reconcileShopLinks('c', keys, me);
    await reconcileShopLinks('c', keys, me);
    expect(playersReceive()).not.toContain(TOWN);
    expect(await seen()).toEqual([TOWN, null]);
    expect(row(SECRET).payload.cash).toBe(400);
  });
});

describe('bringing shops in line', () => {
  const reconcile = () => reconcileShopLinks('c', keys, me);

  it('follows a place and a merchant that become hidden and are opened up again', async () => {
    stored(TOWN, SMITH);
    expect(await reconcile()).toEqual({ stored: 0, failed: [] });
    row(TOWN).visibility = 'gm';
    row(SMITH).visibility = 'gm';
    expect((await reconcile()).stored).toBe(1);
    expect(playersReceive()).not.toMatch(new RegExp(`${TOWN}|${SMITH}`));
    expect(await seen()).toEqual([TOWN, SMITH]);
    expect(row(SECRET).payload).toMatchObject({ cash: 500, notes: 'Owes the guild' });
    expect((await reconcile()).stored).toBe(0);
    row(TOWN).visibility = 'party';
    expect((await reconcile()).stored).toBe(1);
    expect([(row(SHOP).payload as unknown as ShopPayload).worldId, await seen()]).toEqual([TOWN, [TOWN, SMITH]]);
  });

  it('says that there is a hidden place in shops an earlier release left without one', async () => {
    put(SHOP, 'shop', 'party', shopWith(null));
    put(SECRET, 'shop_secret', 'gm', { ...emptyShopSecret(SHOP), links: { worldId: LAIR } });
    expect((await reconcile()).stored).toBe(1);
    expect([shown(), await seen()]).toEqual([[HIDDEN_LINK, null], [LAIR, null]]);
    server.writes = [];
    expect((await reconcile()).stored).toBe(0);
    expect(server.writes).toEqual([]);
  });

  it('keeps the unknown place while its row can not be read', async () => {
    await save(null, shopWith(LAIR));
    secrets()[0].closed = true;
    expect(await seen()).toEqual([HIDDEN_LINK, null]);
    await reconcile();
    secrets()[0].closed = undefined;
    expect([shown(), await seen()]).toEqual([[HIDDEN_LINK, null], [LAIR, null]]);
  });

  it('leaves a place nobody finds alone', async () => {
    stored(id(99));
    expect((await reconcile()).stored).toBe(0);
  });

  it('tells which shop still names something hidden, and loses nothing', async () => {
    stored(LAIR);
    server.fail = (kind) => (kind === 'shop' ? new RequestError(500) : null);
    expect(await reconcile()).toEqual({ stored: 0, failed: ['Forge'] });
    server.fail = null;
    expect(await seen()).toEqual([LAIR, null]);
    expect((await reconcile()).failed).toEqual([]);
    expect(playersReceive()).not.toContain(LAIR);
  });

  it('tells which shop players still receive with a hidden place, drafts not', async () => {
    const told: string[][] = [];
    for (const visibility of ['party', 'gm']) {
      server.rows = server.rows.filter((item) => item.kind === 'world');
      stored(LAIR);
      row(SHOP).visibility = visibility;
      await reconcileShopLinks('c', keys, me, (names) => told.push(names));
    }
    expect(told).toEqual([['Forge'], []]);
  });

  it('never puts a second secret row beside one these keys do not open', async () => {
    stored(LAIR);
    row(SECRET).closed = true;
    // The place stays open for now, so the DM is told
    expect(await reconcile()).toEqual({ stored: 0, failed: ['Forge'] });
    row(SECRET).closed = undefined;
    row(SECRET).late = true;
    expect(await reconcile()).toEqual({ stored: 0, failed: ['Forge'] });
    expect(server.writes).toEqual([]);
  });

  it('is not kept from hiding a place by the left over row of a deleted shop', async () => {
    put(SHOP, 'shop', 'party', shopWith(LAIR));
    put(id(9), 'shop_secret', 'gm', emptyShopSecret(id(8)));
    expect(await reconcile()).toEqual({ stored: 1, failed: [] });
    expect(playersReceive()).not.toContain(LAIR);
  });

  it('loses no place that is opened again while another browser still hides it', async () => {
    stored(TOWN);
    row(TOWN).visibility = 'gm';
    server.gate = async (kind) => {
      if (kind !== 'shop') return;
      server.gate = null;
      row(TOWN).visibility = 'party';
      await reconcile();
    };
    await reconcile();
    await reconcile();
    expect(await seen()).toEqual([TOWN, null]);
    expect(row(SHOP).payload.worldId).toBe(TOWN);
  });
});
