/**
 * The automatic booking when prices can't be loaded and when two DM browsers
 * run at once. The server is a small stand-in for public.save_shop_rows and
 * decide_shop_trade as scripts/db-once.sh checks them against the database:
 * one decision per order, stored together with the rows or not at all.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Identity } from '../../crypto/identity';
import type { CampaignKeys } from '../../campaign/keys';
import { STANDARD_CURRENCY } from '../../campaign/currency';
import { defaultConditionSettings } from '../../items/conditions';
import { DEFAULT_SMITH, emptyShop, emptyShopSecret, type ShopPayload, type ShopSecretPayload } from '../shop';

const { SHOP, SECRET, LINE, CHARACTER, ORDER, world } = vi.hoisted(() => ({
  SHOP: '01900000-0000-7000-8000-0000000000f1',
  SECRET: '01900000-0000-7000-8000-0000000000f2',
  LINE: '01900000-0000-7000-8000-000000000001',
  CHARACTER: '01900000-0000-7000-8000-0000000000c1',
  ORDER: '01900000-0000-7000-8000-0000000000e1',
  world: { keyVersion: 1 as number | null, ref: '', status: 'pending', decisions: [] as string[], entries: [] as unknown[], ledger: [] as unknown[], request: null as object | null, stages: null as object | null, rows: new Map<string, { kind: string; payload: unknown; version: number }>(), library: async (): Promise<{ entries: unknown[] }> => ({ entries: [] }) },
}));

vi.mock('../../campaignContent/client', async (original) => {
  const actual = await original<typeof import('../../campaignContent/client')>();
  const seal = async (_kinds: unknown, input: { kind: string; payload: unknown; previous: { id: string; version: number } }) => ({
    body: { kind: input.kind, payload: input.payload, version: input.previous.version },
    handle: { id: input.previous.id, revision: input.previous.version + 1 },
  });
  return {
    ...actual,
    sealCampaignContent: seal,
    sealedStored: () => undefined,
    fetchCampaignContent: async () => [...world.rows].map(([id, row]) => ({ id, ...row, visibility: 'party', updatedAt: '' })),
    openCampaignContent: async (_kinds: unknown, record: { id: string; kind: string; payload: unknown; version: number }) => ({ ok: true, value: { kind: record.kind, payload: record.payload }, handle: { id: record.id, version: record.version } }),
  };
});
vi.mock('../../campaignContent/library', async (original) => ({ ...(await original<object>()), loadCampaignLibrary: async () => ({ unreadable: [], ruleset: { manifest: { overrides: {} } }, ...(await world.library()) }) }));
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
    ...world.request,
  });
  const actual = await original<typeof import('../../campaign/inventoryStore')>();
  return {
    ...actual,
    fetchPendingInventory: async () => ({ entries: world.status === 'pending' ? [entry()] : [] }),
    fetchInventory: async () => ({ entries: world.ledger }),
    sealCharacterEntry: async (_campaign: string, using: { version?: number }, _identity: unknown, _recipients: unknown, draft: object) => ({ ...draft, dmKeyVersion: using.version ?? 1 }),
    openInventory: async (_campaign: string, response: { entries: unknown[] }) => ({ entries: response.entries.map((stored) => ({ entry: stored, change: change() })), unread: [] }),
    openShopRequests: (entries: readonly unknown[]) => entries,
    countingChanges: () => [],
    decideShopRequest: async (_campaign: string, _id: string, decision: string) => {
      if (world.status !== 'pending') throw new actual.InventoryError(404, 'decided');
      world.status = decision;
      world.decisions.push(decision);
    },
  };
});
vi.mock('../../campaign/currencyStore', async () => {
  const { defaultCurrencyBook } = await vi.importActual<typeof import('../../campaign/currency')>('../../campaign/currency');
  return { loadCurrencyBook: async () => ({ book: defaultCurrencyBook() }) };
});
vi.mock('../../campaign/keys', async (original) => ({
  ...(await original<object>()),
  changedKeys: async (before: { version?: number }) => {
    if (world.keyVersion === null) throw new TypeError('offline');
    return (before.version ?? 1) === world.keyVersion ? null : { ...before, version: world.keyVersion };
  },
}));
vi.mock('../../campaign/parties', async (original) => ({ ...(await original<object>()), fetchMemberships: async () => [] }));
vi.mock('../../items/conditionStore', () => ({ loadConditionSettings: async () => ({ settings: world.stages }) }));
vi.mock('../../characters/client', () => ({ fetchCampaignRecords: async () => [{ id: CHARACTER }] }));
vi.mock('../../srd/wizardSources', () => ({ loadWizardSources: async () => [] }));
vi.mock('../../campaign/startingEquipment', () => ({ loadCharacterBases: async () => new Map([[CHARACTER, { equipment: { items: [], coins: { [`${STANDARD_CURRENCY}:gp`]: 50 } }, gifts: [], incomplete: false }]]) }));
vi.mock('../../campaign/inventory', async (original) => ({ ...(await original<object>()), holdingsCover: () => true, applyInventoryChanges: (base: unknown) => base }));

const { decideShopOrder, missingFrom, processShopRequests, undoShopTrade, updateShop } = await import('../index');

const keys = { dmKeypair: {}, keys: { campaign: {}, dm: {} } } as unknown as CampaignKeys;
const identity = {} as Identity;
const run = () => processShopRequests('campaign', keys, identity);
const stock = () => (world.rows.get(SHOP)!.payload as ShopPayload).stock[0].quantity;
const journal = () => (world.rows.get(SECRET)!.payload as ShopSecretPayload).journal;

/** public.save_shop_rows: the decision first, then the rows; one refusal stores nothing */
function storeRows({ rows, order, entry }: { rows: { id: string; payload: unknown; version: number }[]; order?: { decision: string }; entry?: unknown }): Response {
  beforeStore();
  if (order && world.status !== 'pending') return Response.json({ success: false, code: 'request_decided' }, { status: 404 });
  if (rows.some((row) => world.rows.get(row.id)!.version !== row.version)) return Response.json({ success: false }, { status: 409 });
  // Like the database: an entry has to be sealed for the current DM key
  if (entry && (entry as { dmKeyVersion: number }).dmKeyVersion !== (world.keyVersion ?? 2)) return Response.json({ success: false }, { status: 409 });
  if (order) {
    world.status = order.decision;
    world.decisions.push(order.decision);
  }
  if (entry) world.entries.push(entry);
  for (const row of rows) world.rows.set(row.id, { ...world.rows.get(row.id)!, payload: row.payload, version: row.version + 1 });
  return Response.json({ success: true });
}

/** What another device does right before this one's request arrives */
let beforeStore: () => void = () => undefined;
let online = true;
/** Whether the file of the items has any */
let items = true;
let version = 0;
const longsword = { cost: { quantity: 15, unit: 'gp' }, category: 'weapon' };

beforeEach(async () => {
  const { srd } = await import('../../rules/srd521/__tests__/fixtures');
  const data = srd.get('item', 'longsword')?.data ?? longsword;
  online = true;
  items = true;
  version++;
  // Later than the last address of the prices holds (lib/srd/entries.ts)
  vi.spyOn(Date, 'now').mockReturnValue(version * 120_000);
  world.status = 'pending';
  world.keyVersion = 1;
  world.decisions = [];
  world.entries = [];
  world.ledger = [];
  world.request = null;
  world.stages = null;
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
  beforeStore = () => undefined;
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (!online) throw new TypeError('offline');
    if (url.endsWith('/shop-rows')) return storeRows(JSON.parse(String(init?.body)));
    if (url.startsWith('/api/srd/rules?')) return Response.json({ success: true, files: [`/api/srd/rules/items?lang=en&v=${version}`] });
    if (!items) return Response.json({ success: true, sources: [] });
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
    expect(await run()).toEqual({ booked: 0, declined: 0 });
    expect(world.decisions).toEqual([]);
    expect(stock()).toBe(2);
    online = true;
    expect(await run()).toEqual({ booked: 1, declined: 0 });
    expect(await run()).toEqual({ booked: 0, declined: 0 });
    expect(world.decisions).toEqual(['applied']);
    expect(stock()).toBe(1);
    expect(journal()).toHaveLength(1);
  });

  it('leaves an order waiting when the prices arrive without any item', async () => {
    items = false;
    expect(await run()).toEqual({ booked: 0, declined: 0 });
    expect([world.status, world.decisions]).toEqual(['pending', []]);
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
    expect(await run()).toEqual({ booked: 0, declined: 0 });
    expect(world.decisions).toEqual([]);
  });
});

describe('one booking per order', () => {
  const cash = () => (world.rows.get(SECRET)!.payload as ShopSecretPayload).cash;
  const change = (id: string, payload: object) => {
    const row = world.rows.get(id)!;
    world.rows.set(id, { ...row, payload: { ...(row.payload as object), ...payload }, version: row.version + 1 });
  };

  it('stores nothing when another device decides first', async () => {
    beforeStore = () => {
      world.status = 'declined';
    };
    expect(await run()).toEqual({ booked: 0, declined: 0 });
    expect([stock(), journal(), cash()]).toEqual([2, [], emptyShopSecret(SHOP).cash]);
  });

  it('books once, with the newest rows, when only the secret row changed meanwhile', async () => {
    let first = true;
    beforeStore = () => {
      if (first) change(SECRET, { notes: 'New from another device' });
      first = false;
    };
    expect(await run()).toEqual({ booked: 1, declined: 0 });
    expect(world.decisions).toEqual(['applied']);
    expect(stock()).toBe(1);
    expect(journal()).toHaveLength(1);
    expect((world.rows.get(SECRET)!.payload as ShopSecretPayload).notes).toBe('New from another device');
  });

  it('prices the order again when the last piece was sold meanwhile', async () => {
    let first = true;
    beforeStore = () => {
      if (first) change(SHOP, { stock: [{ id: LINE, ref: world.ref, quantity: 0 }] });
      first = false;
    };
    expect(await run()).toEqual({ booked: 0, declined: 1 });
    expect(world.decisions).toEqual(['declined']);
    expect(stock()).toBe(0);
  });

  it('tells the second DM that the order is decided', async () => {
    beforeStore = () => {
      world.status = 'applied';
    };
    expect(await decideShopOrder('campaign', keys, identity, ORDER, true)).toBeNull();
    expect(journal()).toEqual([]);
  });

  it('leaves the order waiting when the connection breaks while booking, and says so to the DM', async () => {
    beforeStore = () => {
      throw new TypeError('offline');
    };
    expect(await run()).toEqual({ booked: 0, declined: 0 });
    await expect(decideShopOrder('campaign', keys, identity, ORDER, true)).rejects.toThrow('offline');
    expect([world.status, stock()]).toEqual(['pending', 2]);
    beforeStore = () => undefined;
    expect(await run()).toEqual({ booked: 1, declined: 0 });
  });

  it('applies a change of the shop once when the secret row was outdated', async () => {
    let first = true;
    beforeStore = () => {
      if (first) change(SECRET, { notes: 'Meanwhile' });
      first = false;
    };
    await updateShop('campaign', SHOP, (shop, secret) => ({ shop: { ...shop, stock: shop.stock.map((line) => ({ ...line, quantity: line.quantity! + 1 })) }, secret: { ...secret, cash: 5 } }), keys, identity);
    expect([stock(), cash()]).toEqual([3, 5]);
  });
});

describe('undoing a trade', () => {
  const change = { id: ORDER, characterId: CHARACTER, coins: { [`${STANDARD_CURRENCY}:gp`]: -15 }, items: [{ ref: 'srd:item:longsword', quantity: 1 }], reason: '' };
  const undo = (moneyOnly = false) => undoShopTrade('campaign', SHOP, journal()[0], { change, missingItems: [], missingCoins: false } as unknown as Parameters<typeof undoShopTrade>[3], moneyOnly, keys, identity);

  it('gives coins, goods and stock back once when two devices undo it', async () => {
    await run();
    const [first, second] = await Promise.allSettled([undo(), undo()]);
    expect([first.status, second.status]).toEqual(['fulfilled', 'fulfilled']);
    expect(world.entries).toMatchObject([{ coins: { [`${STANDARD_CURRENCY}:gp`]: 15 }, items: [{ ref: 'srd:item:longsword', quantity: -1 }] }]);
    expect([stock(), journal()[0].status]).toEqual([2, 'undone']);
  });

  it('changes nothing when it breaks off, and is whole the next time', async () => {
    await run();
    beforeStore = () => {
      throw new TypeError('offline');
    };
    await expect(undo()).rejects.toThrow('offline');
    expect([stock(), journal()[0].status, world.entries]).toEqual([1, 'booked', []]);
    beforeStore = () => undefined;
    await undo();
    expect([stock(), journal()[0].status, world.entries.length]).toEqual([2, 'undone', 1]);
  });

  it('leaves the goods with the customer when only the money goes back', async () => {
    await run();
    await undo(true);
    expect(world.entries).toMatchObject([{ items: [] }]);
    expect([stock(), journal()[0].status]).toEqual([1, 'undone']);
  });
});

describe('repaired items', () => {
  const line = { ref: 'srd:item:longsword', quantity: 1 };
  const back = [{ ...line, condition: 'good' }];

  it('come back in the same step as the order is booked, and an undo takes them again', async () => {
    world.stages = { ...defaultConditionSettings(), mode: 'standard' };
    world.request = { coins: { [`${STANDARD_CURRENCY}:sp`]: -15 }, items: [{ ...line, condition: 'worn', quantity: -1 }], shop: { id: SHOP, order: { buy: [], sell: [], repair: [{ ...line, condition: 'worn', target: 'good' }], haggle: {} } } };
    const shop = world.rows.get(SHOP)!;
    world.rows.set(SHOP, { ...shop, payload: { ...(shop.payload as ShopPayload), type: 'smithy', services: { buys: ['gear'], repairs: ['gear', 'weapon'] }, smith: DEFAULT_SMITH } });
    beforeStore = () => {
      throw new TypeError('offline');
    };
    await run();
    expect([world.status, world.entries, journal()]).toEqual(['pending', [], []]);
    beforeStore = () => undefined;
    expect(await run()).toEqual({ booked: 1, declined: 0 });
    expect(world.entries).toMatchObject([{ id: journal()[0].returnId, characterId: CHARACTER, coins: {}, items: back }]);
    expect(journal()[0].returned).toBe(true);
    await run();
    expect(world.entries).toHaveLength(1);

    const change = { id: ORDER, characterId: CHARACTER, reason: '', ...world.request };
    await undoShopTrade('campaign', SHOP, journal()[0], { change, missingItems: [], missingCoins: false } as unknown as Parameters<typeof undoShopTrade>[3], false, keys, identity);
    expect(world.entries[1]).toMatchObject({ coins: { [`${STANDARD_CURRENCY}:sp`]: 15 }, items: [{ ...line, condition: 'worn', quantity: 1 }, { ...line, condition: 'good', quantity: -1 }] });
  });

  /** A trade the release before booked without giving the items back */
  const older = () => {
    const secret = world.rows.get(SECRET)!;
    world.status = 'applied';
    world.rows.set(SECRET, {
      ...secret,
      payload: { ...(secret.payload as ShopSecretPayload), journal: [{ id: ORDER, at: '2026-12-24T10:00:00.000Z', characterId: CHARACTER, status: 'booked', bought: [], sold: [], total: 150, repaired: [{ ...line, from: 'worn', target: 'good', to: 'good', price: 150 }], returnId: ORDER, returned: false }] },
    });
  };

  it('of an older trade come back once when two devices look after them', async () => {
    older();
    await Promise.all([run(), run()]);
    expect(world.entries).toMatchObject([{ id: ORDER, items: back }]);
    expect(journal()[0].returned).toBe(true);
  });

  it('of an older trade are only marked when the ledger already has them', async () => {
    older();
    world.ledger = [{ id: ORDER }];
    await run();
    expect([world.entries, journal()[0].returned]).toEqual([[], true]);
  });
});

describe('an order at a shop whose place players must not see', () => {
  const [LAIR, SPY] = ['01900000-0000-7000-8000-0000000000d1', '01900000-0000-7000-8000-0000000000d2'];
  const hidden = { worldId: LAIR, merchantId: SPY };
  const both = () => [JSON.stringify(world.rows.get(SHOP)!.payload), (world.rows.get(SECRET)!.payload as ShopSecretPayload).links];
  beforeEach(() => {
    world.rows.set(SECRET, { kind: 'shop_secret', version: 1, payload: { ...emptyShopSecret(SHOP), links: hidden } });
  });

  it.each([
    ['is booked', () => run(), 1],
    ['is approved', () => decideShopOrder('campaign', keys, identity, ORDER, true), 1],
    ['is declined', () => decideShopOrder('campaign', keys, identity, ORDER, false), 2],
  ])('keeps both out of the shop when it %s', async (_name, decide, left) => {
    await decide();
    const [shop, links] = both();
    expect(shop).not.toMatch(new RegExp(`${LAIR}|${SPY}`));
    expect([links, stock(), journal().length]).toEqual([hidden, left, 1]);
  });

  it('keeps them out when the trade is undone', async () => {
    await run();
    const change = { id: ORDER, characterId: CHARACTER, reason: '', coins: {}, items: [] };
    await undoShopTrade('campaign', SHOP, journal()[0], { change, missingItems: [], missingCoins: false } as unknown as Parameters<typeof undoShopTrade>[3], false, keys, identity);
    const [shop, links] = both();
    expect(shop).not.toMatch(new RegExp(`${LAIR}|${SPY}`));
    expect([links, stock()]).toEqual([hidden, 2]);
  });
});

describe('a campaign key replaced while the page was open', () => {
  const undo = () => {
    const change = { id: ORDER, characterId: CHARACTER, reason: '', coins: {}, items: [] };
    return undoShopTrade('campaign', SHOP, journal()[0], { change, missingItems: [], missingCoins: false } as unknown as Parameters<typeof undoShopTrade>[3], false, keys, identity);
  };
  beforeEach(async () => {
    await run();
  });

  it('undoes a trade once, with an entry for the new key', async () => {
    world.keyVersion = 2;
    await undo();
    expect(world.entries).toMatchObject([{ characterId: CHARACTER, dmKeyVersion: 2 }]);
    expect([stock(), journal()[0].status]).toEqual([2, 'undone']);
  });

  it('stores nothing and says so when the new key can’t be fetched', async () => {
    world.keyVersion = null;
    await expect(undo()).rejects.toMatchObject({ status: 409 });
    expect([world.entries, stock(), journal()[0].status]).toEqual([[], 1, 'booked']);
  });
});

describe('what an undo misses', () => {
  const dagger = { ref: 'srd:item:dagger', quantity: 1 };

  it('finds what was bought without a stage in the default stage', () => {
    expect(missingFrom([{ ...dagger, condition: 'good' }], [dagger], 'good')).toEqual([]);
    expect(missingFrom([{ ...dagger, condition: 'worn' }], [dagger], 'good')).toEqual([{ ...dagger, condition: 'good' }]);
  });

  it('ignores stages while item conditions are off', () => {
    expect(missingFrom([dagger], [{ ...dagger, condition: 'good' }], null)).toEqual([]);
  });

  it('counts one piece once when it was bought and another came back repaired', () => {
    expect(missingFrom([{ ...dagger, condition: 'good' }], [dagger, { ...dagger, condition: 'good' }], 'good')).toEqual([{ ...dagger, condition: 'good' }]);
  });
});
