/**
 * The automatic booking when prices can't be loaded and when two DM browsers
 * run at once. The server is a small stand-in: it lets one browser decide an
 * order and refuses saves of outdated rows, as the database does.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Identity } from '../../crypto/identity';
import type { CampaignKeys } from '../../campaign/keys';
import { STANDARD_CURRENCY } from '../../campaign/currency';
import { emptyShop, emptyShopSecret, type ShopPayload, type ShopSecretPayload } from '../shop';

const { SHOP, SECRET, LINE, CHARACTER, ORDER, world } = vi.hoisted(() => ({
  SHOP: '01900000-0000-7000-8000-0000000000f1',
  SECRET: '01900000-0000-7000-8000-0000000000f2',
  LINE: '01900000-0000-7000-8000-000000000001',
  CHARACTER: '01900000-0000-7000-8000-0000000000c1',
  ORDER: '01900000-0000-7000-8000-0000000000e1',
  world: { ref: '', status: 'pending', decisions: [] as string[], rows: new Map<string, { kind: string; payload: unknown; version: number }>(), library: async (): Promise<{ entries: unknown[] }> => ({ entries: [] }) },
}));

vi.mock('../../campaignContent/client', async (original) => {
  const actual = await original<typeof import('../../campaignContent/client')>();
  return {
    ...actual,
    fetchCampaignContent: async () => [...world.rows].map(([id, row]) => ({ id, ...row, visibility: 'party', updatedAt: '' })),
    openCampaignContent: async (_kinds: unknown, record: { id: string; kind: string; payload: unknown; version: number }) => ({ ok: true, value: { kind: record.kind, payload: record.payload }, handle: { id: record.id, version: record.version } }),
    saveCampaignContent: async (_kinds: unknown, input: { payload: unknown; previous: { id: string; version: number } }) => {
      const row = world.rows.get(input.previous.id)!;
      if (row.version !== input.previous.version) throw new actual.ContentRequestError(409, 'conflict');
      world.rows.set(input.previous.id, { ...row, payload: input.payload, version: row.version + 1 });
    },
  };
});
vi.mock('../../campaignContent/library', async (original) => ({ ...(await original<object>()), loadCampaignLibrary: () => world.library() }));
vi.mock('../../campaign/inventoryStore', async (original) => {
  const entry = () => ({ id: ORDER, shopId: SHOP, distributionId: ORDER, characterId: CHARACTER, status: world.status, createdAt: '' });
  const change = () => ({
    id: ORDER,
    characterId: CHARACTER,
    kind: 'shop',
    coins: { [`${STANDARD_CURRENCY}:gp`]: -15 },
    items: [{ ref: world.ref, quantity: 1 }],
    reason: '',
    shop: { id: SHOP, order: { buy: [{ stockId: LINE, quantity: 1 }], sell: [], haggle: {} } },
  });
  return {
    ...(await original<object>()),
    fetchPendingInventory: async () => ({ entries: world.status === 'pending' ? [entry()] : [] }),
    fetchInventory: async () => ({ entries: [] }),
    openInventory: async (_campaign: string, response: { entries: unknown[] }) => ({ entries: response.entries.map((stored) => ({ entry: stored, change: change() })) }),
    openShopRequests: (entries: readonly unknown[]) => entries,
    countingChanges: () => [],
    decideShopRequest: async (_campaign: string, _id: string, decision: string) => {
      if (world.status !== 'pending') throw new Error('decided');
      world.status = decision;
      world.decisions.push(decision);
    },
  };
});
vi.mock('../../campaign/currencyStore', async () => {
  const { defaultCurrencyBook } = await vi.importActual<typeof import('../../campaign/currency')>('../../campaign/currency');
  return { loadCurrencyBook: async () => ({ book: defaultCurrencyBook() }) };
});
vi.mock('../../campaign/parties', async (original) => ({ ...(await original<object>()), fetchMemberships: async () => [] }));
vi.mock('../../items/conditionStore', () => ({ loadConditionSettings: async () => ({ settings: null }) }));
vi.mock('../../characters/client', () => ({ fetchCampaignRecords: async () => [{ id: CHARACTER }] }));
vi.mock('../../srd/wizardSources', () => ({ loadWizardSources: async () => [] }));
vi.mock('../../encounters/initiative', () => ({ loadCharacterSheets: async () => new Map([[CHARACTER, { sheet: { equipment: { items: [], coins: { [`${STANDARD_CURRENCY}:gp`]: 50 } } } }]]) }));
vi.mock('../../campaign/inventory', async (original) => ({ ...(await original<object>()), holdingsCover: () => true, applyInventoryChanges: (base: unknown) => base }));

const { processShopRequests } = await import('../index');

const keys = { dmKeypair: {} } as CampaignKeys;
const identity = {} as Identity;
const run = () => processShopRequests('campaign', keys, identity);
const stock = () => (world.rows.get(SHOP)!.payload as ShopPayload).stock[0].quantity;
const journal = () => (world.rows.get(SECRET)!.payload as ShopSecretPayload).journal;

let online = true;
let version = 0;
const longsword = { cost: { quantity: 15, unit: 'gp' }, category: 'weapon' };

beforeEach(async () => {
  const { srd } = await import('../../rules/srd521/__tests__/fixtures');
  const data = srd.get('item', 'longsword')?.data ?? longsword;
  online = true;
  version++;
  // Later than the last address of the prices holds (lib/srd/entries.ts)
  vi.spyOn(Date, 'now').mockReturnValue(version * 120_000);
  world.status = 'pending';
  world.decisions = [];
  world.library = async () => ({ entries: [] });
  const sell = (ref: string) => {
    world.ref = ref;
    world.rows = new Map([
      [SHOP, { kind: 'shop', version: 1, payload: { ...emptyShop('Smithy'), stock: [{ id: LINE, ref, quantity: 2 }] } }],
      [SECRET, { kind: 'shop_secret', version: 1, payload: emptyShopSecret(SHOP) }],
    ]);
  };
  sell('srd:item:longsword');
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.stubGlobal('fetch', async (url: string) => {
    if (!online) throw new TypeError('offline');
    if (url.startsWith('/api/srd/rules?')) return Response.json({ success: true, files: [`/api/srd/rules/items?lang=en&v=${version}`] });
    return Response.json({ success: true, sources: [{ kind: 'item', slug: 'longsword', name: { en: 'Longsword' }, data }] });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('booking when prices are missing', () => {
  it('leaves an order waiting when the SRD prices do not load, and books it once afterwards', async () => {
    online = false;
    await expect(run()).rejects.toThrow();
    expect(world.decisions).toEqual([]);
    expect(stock()).toBe(2);
    online = true;
    expect(await run()).toEqual({ booked: 1, declined: 0 });
    expect(await run()).toEqual({ booked: 0, declined: 0 });
    expect(world.decisions).toEqual(['applied']);
    expect(stock()).toBe(1);
    expect(journal()).toHaveLength(1);
  });

  it('books once when two browsers run at the same time after the failure', async () => {
    online = false;
    await Promise.allSettled([run(), run()]);
    online = true;
    const results = await Promise.all([run(), run()]);
    expect(results.map((result) => result.booked).sort()).toEqual([0, 1]);
    expect(world.decisions).toEqual(['applied']);
    expect(stock()).toBe(1);
    expect(journal()).toHaveLength(1);
  });

  it('declines an item the SRD does not have, once', async () => {
    world.ref = 'srd:item:nothing-like-this';
    world.rows.set(SHOP, { kind: 'shop', version: 1, payload: { ...emptyShop('Smithy'), stock: [{ id: LINE, ref: world.ref, quantity: 2 }] } });
    expect(await run()).toEqual({ booked: 0, declined: 1 });
    expect(await run()).toEqual({ booked: 0, declined: 0 });
    expect(world.decisions).toEqual(['declined']);
  });

  it('leaves an order waiting when the campaign library does not load', async () => {
    world.ref = 'campaign:01900000-0000-7000-8000-0000000000b1@1';
    world.rows.set(SHOP, { kind: 'shop', version: 1, payload: { ...emptyShop('Smithy'), stock: [{ id: LINE, ref: world.ref, quantity: 2 }] } });
    world.library = async () => Promise.reject(new Error('offline'));
    await expect(run()).rejects.toThrow('offline');
    expect(world.decisions).toEqual([]);
  });
});
