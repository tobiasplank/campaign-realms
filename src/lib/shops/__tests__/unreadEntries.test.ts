/**
 * Shop orders, transfers and repaired items while entries can't be read
 * (after a change of the DM key, until their readers wrapped them for the new
 * one): every browser waits, and the next run decides once they open. Real
 * sealed entries; the server and the shop rows are kept in memory.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateRawAesKey } from '../../crypto/aes';
import { deriveDmKeypair } from '../../crypto/campaignKeys';
import { sealInventoryChange, wrapInventoryKeyFor } from '../../crypto/inventory';
import { generateSigningKeypair, serializeSigningPrivateKeys, serializeSigningPublicKeys } from '../../crypto/signing';
import type { InventoryChange } from '../../campaign/inventory';
import type { InventoryResponse, StoredInventoryEntry } from '../../campaign/inventoryWire';
import { DEFAULT_SMITH, emptyShop, emptyShopSecret, type ShopEvent, type ShopPayload, type ShopSecretPayload } from '../shop';

const h = vi.hoisted(() => ({
  SHOP: '01900000-0000-7000-8000-0000000000f1',
  SECRET: '01900000-0000-7000-8000-0000000000f2',
  LINE: '01900000-0000-7000-8000-000000000001',
  ALICE: '01900000-0000-7000-8000-0000000000c1',
  BRAM: '01900000-0000-7000-8000-0000000000c2',
  DIST: '01900000-0000-7000-8000-0000000000e1',
  AUTHOR: '01900000-0000-7000-8000-0000000000a1',
  BACK: '01900000-0000-7000-8000-0000000000b9',
  world: { entries: [] as { status: string; checkState: string | null; distributionId: string | null; characterId: string | null }[], rows: new Map<string, { kind: string; payload: unknown }>(), closedRows: new Set<string>(), missing: {} as { book?: true; conditions?: true; library?: true; sheet?: true; parties?: true; prices?: number; rows?: { id: string; kind: string; reason: string }[] }, given: [] as unknown[], authors: {} as Record<string, unknown> },
}));
const { SHOP, SECRET, LINE, ALICE, BRAM, DIST, AUTHOR, BACK, world } = h;

vi.mock('../../campaign/inventoryStore', async (original) => {
  const answer = (keep: (entry: (typeof world.entries)[number]) => boolean) => ({ entries: h.world.entries.filter(keep), authors: h.world.authors, owners: {}, members: {} });
  const decide = (id: string, change: object) => h.world.entries.filter((entry) => entry.distributionId === id).forEach((entry) => Object.assign(entry, change));
  return {
    ...(await original<object>()),
    fetchPendingInventory: async () => answer((entry) => entry.status === 'pending'),
    fetchWaitingTransfers: async () => answer((entry) => entry.checkState === 'waiting' && entry.status === 'applied'),
    fetchInventory: async (_campaign: string, ids: string[]) => answer((entry) => ids.includes(entry.characterId ?? '')),
    checkTransfer: async (_campaign: string, id: string, confirmed: boolean) => {
      decide(id, confirmed ? { checkState: 'confirmed' } : { checkState: 'declined', status: 'declined' });
      return true;
    },
    decideShopRequest: async (_campaign: string, id: string, status: string) => decide(id, { status }),
    sealCharacterEntry: async (_campaign: string, _keys: unknown, _identity: unknown, _recipients: unknown, draft: unknown) => draft,
  };
});
vi.mock('../../campaignContent/client', async (original) => ({
  ...(await original<object>()),
  fetchCampaignContent: async () => [...h.world.rows].map(([id, row]) => ({ id, ...row, visibility: 'party', updatedAt: '' })),
  openCampaignContent: async (_kinds: unknown, record: { id: string; kind: string; payload: unknown }) =>
    h.world.closedRows.has(record.id) ? { ok: false, reason: 'no-key' } : { ok: true, value: { kind: record.kind, payload: record.payload }, handle: { id: record.id } },
  sealedStored: () => undefined,
  sealCampaignContent: async (_kinds: unknown, input: { kind: string; payload: unknown; previous: { id: string } }) => ({ body: { kind: input.kind, payload: input.payload }, handle: { id: input.previous.id } }),
}));
vi.mock('../../campaignContent/library', async (original) => ({ ...(await original<object>()), loadCampaignLibrary: async () => {
    if (h.world.missing.library) throw new Error('ruleset-unreadable');
    return { entries: [], unreadable: h.world.missing.rows ?? [], ruleset: { manifest: { overrides: {}, characterOptions: {} } } };
  } }));
vi.mock('../../campaign/currencyStore', async () => ({ loadCurrencyBook: async () => ({ book: (await vi.importActual<typeof import('../../campaign/currency')>('../../campaign/currency')).defaultCurrencyBook(), unreadable: !!h.world.missing.book }) }));
vi.mock('../../campaign/parties', async (original) => ({ ...(await original<object>()), fetchMemberships: async () => {
    if (h.world.missing.parties) throw new Error('offline');
    return [];
  } }));
vi.mock('../../campaign/memberKeys', () => ({ fetchMemberKeys: async () => [] }));
vi.mock('../../items/conditionStore', () => ({ loadConditionSettings: async () => ({ settings: null, unreadable: !!h.world.missing.conditions }) }));
vi.mock('../../characters/client', () => ({ fetchCampaignRecords: async () => [{ id: h.ALICE }, { id: h.BRAM }] }));
vi.mock('../../srd/wizardSources', () => ({ loadWizardSources: async () => [] }));
vi.mock('../../srd/entries', async (original) => {
  const { srd } = await vi.importActual<typeof import('../../rules/srd521/__tests__/fixtures')>('../../rules/srd521/__tests__/fixtures');
  return {
    ...(await original<object>()),
    srdEntries: async () => {
      if (h.world.missing.prices === 503) throw new Error('offline');
      return new Map(h.world.missing.prices === 404 ? [] : [['longsword', { data: srd.get('item', 'longsword')!.data }]]);
    },
  };
});
// Alice and Bram start with 20 gold pieces each
vi.mock('../../campaign/startingEquipment', () => ({ loadCharacterBases: async () => new Map([h.ALICE, h.BRAM].map((id) => [id, { equipment: { items: [], coins: 2000 }, gifts: [], incomplete: !!h.world.missing.sheet }])) }));

const { decideShopOrder, loadDecisionRequests, processShopRequests, updateShop } = await import('../index');
const { processTransferChecks } = await import('../../campaign/transferChecks');
const { openInventory } = await import('../../campaign/inventoryStore');
const { unreadTransfers } = await import('../../campaign/transferChecks');

const CAMPAIGN = '01a240e4-26d7-79b3-b850-bfdd13a7bc1d';
const signer = generateSigningKeypair();
const browser = async (version: number) => {
  const key = generateRawAesKey();
  return { campaignId: CAMPAIGN, keys: { campaign: { key, version }, dm: { key, version } }, dmKeypair: await deriveDmKeypair(key, CAMPAIGN, version) };
};
const before = await browser(1);
const after = await browser(2);
/** A DM browser with the current key, and one that still has the earlier one */
const NOW = after as never;
const EARLIER = before as never;
const ME = {} as never;

const wraps = new Map<string, () => Promise<void>>();
let count = 0;
type Change = Partial<Omit<InventoryChange, 'characterId' | 'partyId' | 'v'>>;

/** Stores an entry; `old`: wrapped for the earlier DM key until `wrapAgain` */
async function add(holder: string, change: Change, more: Partial<StoredInventoryEntry> = {}, old = false): Promise<StoredInventoryEntry> {
  const id = `01a25000-0000-7000-8000-${String(++count).padStart(12, '0')}`;
  const key = generateRawAesKey();
  const ctx = { campaignId: CAMPAIGN, holder };
  const wrap = async (keys: typeof before) => ({ dmKeyVersion: keys.keys.dm.version, dmWrappedKey: await wrapInventoryKeyFor(key, ctx, 'dm', keys.keys.dm.version, keys.dmKeypair.publicKeys) });
  const entry: StoredInventoryEntry = {
    id,
    characterId: holder,
    partyId: null,
    authorId: AUTHOR,
    authorRole: 'dm',
    status: 'applied',
    distributionId: null,
    readerKeyVersion: 1,
    readerWrappedKey: null,
    sealed: await sealInventoryChange(key, ctx, { v: 2, id, characterId: holder, coins: {}, items: [], reason: '', ...change }, serializeSigningPrivateKeys(signer)),
    createdAt: new Date(Date.UTC(2026, 11, 24, 10, 0, count)).toISOString(),
    decidedBy: null,
    shopId: null,
    checkState: null,
    ...(await wrap(old ? before : after)),
    ...more,
  };
  world.entries.push(entry);
  if (old) wraps.set(id, async () => void Object.assign(entry, await wrap(after)));
  return entry;
}
/** What the readers' browsers do when they open the campaign */
const wrapAgain = async () => {
  for (const wrap of wraps.values()) await wrap();
};

const gold = (amount: number) => ({ 'srd:gp': amount });
/** Alice orders a longsword for 15 gold pieces */
const order = (old = false, haggle = {}) =>
  add(
    ALICE,
    { kind: 'shop', coins: gold(-15), items: [{ ref: 'srd:item:longsword', quantity: 1 }], shop: { id: SHOP, order: { buy: [{ stockId: LINE, quantity: 1 }], sell: [], haggle } } },
    { authorRole: 'owner', status: 'pending', distributionId: DIST, shopId: SHOP },
    old,
  );
/** Alice gives Bram 15 gold pieces */
async function gift(old = false) {
  const transfer = { [ALICE]: { coins: gold(-15), items: [] }, [BRAM]: { coins: gold(15), items: [] } };
  const more = { authorRole: 'owner', checkState: 'waiting', distributionId: DIST } as const;
  return [await add(ALICE, { kind: 'trade', coins: gold(-15), transfer }, more, old), await add(BRAM, { kind: 'trade', coins: gold(15), transfer }, more, old)];
}
const damage = (entry: StoredInventoryEntry) => Object.assign(entry, { sealed: { ...entry.sealed, signature: entry.sealed.signature.replace(/^./, (c) => (c === 'A' ? 'B' : 'A')) } });

const shopRun = (keys = NOW) => processShopRequests(CAMPAIGN, keys, ME);
const checkRun = (keys = NOW) => processTransferChecks(CAMPAIGN, keys, ME);
const stock = () => (world.rows.get(SHOP)!.payload as ShopPayload).stock[0].quantity;
const secret = () => world.rows.get(SECRET)!.payload as ShopSecretPayload;
const NONE = { booked: 0, declined: 0 };
const LEFT = { confirmed: 0, declined: 0, papers: 0, sides: 0, unchecked: 1 };

beforeEach(() => {
  Object.assign(world, { entries: [], given: [], missing: {}, closedRows: new Set(), authors: { [AUTHOR]: serializeSigningPublicKeys(signer) } });
  wraps.clear();
  world.rows = new Map<string, { kind: string; payload: unknown }>([
    [SHOP, { kind: 'shop', payload: { ...emptyShop('Smithy'), smith: DEFAULT_SMITH, stock: [{ id: LINE, ref: 'srd:item:longsword', quantity: 2 }] } }],
    [SECRET, { kind: 'shop_secret', payload: emptyShopSecret(SHOP) }],
  ]);
  // Rows, decision and entry of a booking arrive in one request
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { rows: { id: string; kind: string; payload: unknown }[]; order?: { distributionId: string; decision: string }; entry?: unknown };
    for (const { id, ...row } of body.rows) world.rows.set(id, row);
    for (const entry of world.entries) if (body.order && entry.distributionId === body.order.distributionId) entry.status = body.order.decision;
    if (body.entry) world.given.push(body.entry);
    return Response.json({ success: true });
  });
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => vi.unstubAllGlobals());

describe('shop orders', () => {
  it('waits for an order that opens later, then books it', async () => {
    const entry = await order(true);
    expect(await shopRun()).toEqual(NONE);
    expect(entry.status).toBe('pending');
    expect(await loadDecisionRequests(CAMPAIGN, NOW, ME)).toMatchObject([{ distributionId: DIST, shopId: SHOP, characterId: ALICE, unchecked: 'order', outlook: 'waiting', priced: null }]);
    await wrapAgain();
    expect(await shopRun()).toEqual({ booked: 1, declined: 0 });
    expect([entry.status, stock()]).toEqual(['applied', 1]);
  });

  it('waits for the customer’s entries, whichever way they turn out', async () => {
    await add(ALICE, { coins: gold(-10) });
    await add(ALICE, { coins: gold(30) }, {}, true);
    const entry = await order();
    expect(await shopRun()).toEqual(NONE);
    expect(await loadDecisionRequests(CAMPAIGN, NOW, ME)).toMatchObject([{ unchecked: 'holdings', outlook: 'waiting', priced: { problems: [] } }]);
    await wrapAgain();
    expect(await loadDecisionRequests(CAMPAIGN, NOW, ME)).toEqual([]);
    expect(await shopRun()).toEqual({ booked: 1, declined: 0 });
    expect(entry.status).toBe('applied');
  });

  it('declines after the wait when the customer can’t pay', async () => {
    await add(ALICE, { coins: gold(-18) }, {}, true);
    const entry = await order();
    expect(await shopRun()).toEqual(NONE);
    await wrapAgain();
    expect(await shopRun()).toEqual({ booked: 0, declined: 1 });
    expect([entry.status, stock()]).toEqual(['declined', 2]);
  });

  it('ignores entries of others and entries that never count', async () => {
    await add(BRAM, { coins: gold(5) }, {}, true);
    await add(ALICE, { coins: gold(5) }, { status: 'withdrawn' }, true);
    await order();
    expect(await shopRun()).toEqual({ booked: 1, declined: 0 });
  });

  it('declines a damaged order, and asks a DM about a damaged entry of the customer', async () => {
    damage(await order());
    expect(await shopRun()).toEqual({ booked: 0, declined: 1 });
    world.entries = [];
    damage(await add(ALICE, { coins: gold(5) }));
    await order();
    expect(await shopRun()).toEqual(NONE);
    expect(await loadDecisionRequests(CAMPAIGN, NOW, ME)).toMatchObject([{ unchecked: 'holdings', outlook: 'lasting' }]);
    expect(await decideShopOrder(CAMPAIGN, NOW, ME, DIST, true)).toBe('booked');
  });

  it('keeps an order whose author’s keys are missing, which a DM may decline', async () => {
    const entry = await order();
    world.authors = {};
    expect(await shopRun()).toEqual(NONE);
    expect(await loadDecisionRequests(CAMPAIGN, NOW, ME)).toMatchObject([{ unchecked: 'order', outlook: 'lasting' }]);
    expect(await decideShopOrder(CAMPAIGN, NOW, ME, DIST, true)).toBe('waiting');
    expect(entry.status).toBe('pending');
    expect(await decideShopOrder(CAMPAIGN, NOW, ME, DIST, false)).toBe('declined');
  });

  it.each([
    ['shop', SHOP],
    ['cash', SECRET],
  ])('waits while the %s can’t be read and leaves its rows alone', async (_name, row) => {
    const entry = await order();
    const rows = new Map(world.rows);
    world.closedRows.add(row);
    expect(await shopRun()).toEqual(NONE);
    await expect(updateShop(CAMPAIGN, SHOP, (shop, current) => ({ shop, secret: { ...current, cash: 5 } }), NOW, ME)).rejects.toThrow();
    expect([entry.status, world.rows]).toEqual(['pending', rows]);
    expect(await loadDecisionRequests(CAMPAIGN, NOW, ME)).toMatchObject([{ unchecked: 'shop', priced: null }]);
    world.closedRows.clear();
    expect(await shopRun()).toEqual({ booked: 1, declined: 0 });
  });

  it('gives a repaired item back once, also when that entry opens later', async () => {
    const back = await add(ALICE, { id: BACK, items: [{ ref: 'srd:item:longsword', quantity: 1, condition: 'good' }] }, {}, true);
    const event = { id: DIST, at: back.createdAt, characterId: ALICE, status: 'booked', bought: [], sold: [], total: 150, repaired: [{ ref: 'srd:item:longsword', quantity: 1, from: 'worn', target: 'good', to: 'good', price: 150 }], returnId: BACK, returned: false } as ShopEvent;
    secret().journal = [event];
    await shopRun();
    expect([world.given, secret().journal[0].returned]).toEqual([[], false]);
    await wrapAgain();
    await shopRun();
    expect([world.given, secret().journal[0].returned]).toEqual([[], true]);
  });
});

describe('transfers', () => {
  it('waits for a transfer that opens later, then confirms it', async () => {
    const [entry] = await gift(true);
    expect(await checkRun()).toEqual(LEFT);
    const opened = await openInventory(CAMPAIGN, { entries: world.entries as StoredInventoryEntry[], authors: world.authors, owners: {}, members: {} } as InventoryResponse, { kind: 'dm', keys: NOW });
    expect(unreadTransfers(opened.entries, opened.unread)).toMatchObject([{ distributionId: DIST, authorId: AUTHOR, holders: [ALICE, BRAM], outlook: 'waiting' }]);
    await wrapAgain();
    expect(await checkRun()).toEqual({ confirmed: 1, declined: 0, papers: 0, sides: 0, unchecked: 0 });
    expect(entry.checkState).toBe('confirmed');
  });

  it.each([
    ['confirms', 30, 1, 0],
    ['declines', -18, 0, 1],
  ])('waits for the giver’s entries, then %s', async (_name, amount, confirmed, declined) => {
    await add(ALICE, { coins: gold(amount) }, {}, true);
    await gift();
    expect(await checkRun()).toEqual(LEFT);
    await wrapAgain();
    expect(await checkRun()).toEqual({ confirmed, declined, papers: 0, sides: 0, unchecked: 0 });
  });

  it('declines a transfer with a damaged side', async () => {
    damage((await gift(true))[1]);
    // The damage shows only with the right key
    await wrapAgain();
    expect(await checkRun()).toEqual({ confirmed: 0, declined: 1, papers: 0, sides: 0, unchecked: 0 });
  });

  it('names a deleted side as the reason, not what the giver holds', async () => {
    await gift();
    // The other entry has no holder any more, so the server leaves it out
    world.entries.pop();
    expect(await checkRun()).toEqual({ confirmed: 0, declined: 1, papers: 0, sides: 1, unchecked: 0 });
  });
});

describe('rules content that can’t be read', () => {
  const ITEM = '01900000-0000-7000-8000-0000000000d1';
  const OTHER = '01900000-0000-7000-8000-0000000000d2';
  const missingItem = (id: string, reason: string) => ({ rows: [{ id, kind: 'item', reason }] });
  const sellOwnItem = () => ((world.rows.get(SHOP)!.payload as ShopPayload).stock[0].ref = `campaign:${ITEM}`);

  it.each([
    ['currencies', { book: true }, 'rules'],
    ['conditions', { conditions: true }, 'rules'],
    ['customer’s parties', { parties: true }, 'rules'],
    ['price of the item', { prices: 503 }, 'rules'],
    // It says which SRD items have a variant with a price of its own
    ['ruleset', { library: true }, 'rules'],
    ['content whose key is missing', missingItem(OTHER, 'no-key'), 'sheet'],
    ['content of the customer’s sheet', { sheet: true }, 'sheet'],
  ] as const)('an order waits for the %s, then is booked', async (_name, missing, unchecked) => {
    const entry = await order();
    world.missing = missing as typeof world.missing;
    expect(await shopRun()).toEqual(NONE);
    expect(entry.status).toBe('pending');
    const [request] = await loadDecisionRequests(CAMPAIGN, NOW, ME);
    expect([request.unchecked, request.priced === null]).toEqual([unchecked, unchecked === 'rules']);
    world.missing = {};
    expect(await shopRun()).toEqual({ booked: 1, declined: 0 });
  });

  it.each(['no-key', 'damaged'])('an order of an own item waits while that item is unreadable (%s), and a DM can’t book it at a wrong price', async (reason) => {
    sellOwnItem();
    const entry = await order();
    world.missing = missingItem(ITEM, reason);
    expect(await shopRun()).toEqual(NONE);
    expect(await loadDecisionRequests(CAMPAIGN, NOW, ME)).toMatchObject([{ unchecked: 'rules', priced: null }]);
    expect(await decideShopOrder(CAMPAIGN, NOW, ME, DIST, true)).toBe('waiting');
    expect([entry.status, stock()]).toEqual(['pending', 2]);
    expect(await decideShopOrder(CAMPAIGN, NOW, ME, DIST, false)).toBe('declined');
  });

  it('damaged content an order has nothing to do with holds up nobody', async () => {
    world.missing = missingItem(OTHER, 'damaged');
    await order();
    expect(await shopRun()).toEqual({ booked: 1, declined: 0 });
    world.entries = [];
    await gift();
    expect(await checkRun()).toEqual({ confirmed: 1, declined: 0, papers: 0, sides: 0, unchecked: 0 });
  });

  it('an item the SRD doesn’t have is declined, not awaited', async () => {
    await order();
    world.missing = { prices: 404 };
    expect(await shopRun()).toEqual({ booked: 0, declined: 1 });
  });

  it('a browser without the campaign key decides nothing by itself, a DM still can', async () => {
    const { campaign: _missing, ...rest } = after.keys;
    const keys = { ...after, keys: rest } as never;
    const entry = await order();
    expect(await shopRun(keys)).toEqual(NONE);
    expect(await loadDecisionRequests(CAMPAIGN, keys, ME)).toMatchObject([{ unchecked: 'sheet' }]);
    world.entries = [];
    await gift();
    expect(await checkRun(keys)).toEqual({ ...LEFT, unchecked: 0 });
    world.entries = [entry as never];
    expect(await decideShopOrder(CAMPAIGN, keys, ME, DIST, true)).toBe('booked');
  });

  it('a DM books by hand what only lacks the customer’s sheet', async () => {
    await order();
    world.missing = { sheet: true };
    expect(await decideShopOrder(CAMPAIGN, NOW, ME, DIST, true)).toBe('booked');
  });

  it.each([
    ['currencies', { book: true }],
    ['conditions', { conditions: true }],
    ['ruleset', { library: true }],
    ['content whose key is missing', missingItem(OTHER, 'no-key')],
    ['content of the giver’s sheet', { sheet: true }],
  ] as const)('a transfer waits for the %s, then is confirmed', async (_name, missing) => {
    await gift();
    world.missing = missing as typeof world.missing;
    expect(await checkRun()).toEqual(LEFT);
    world.missing = {};
    expect(await checkRun()).toEqual({ confirmed: 1, declined: 0, papers: 0, sides: 0, unchecked: 0 });
  });
});

describe('two DM browsers, one with the earlier key', () => {
  it('neither decides on half a ledger, and the one with the current key goes on', async () => {
    await add(ALICE, { coins: gold(-18) }, {}, true);
    await add(ALICE, { coins: gold(30) });
    const [entry] = await gift();
    expect(await checkRun(EARLIER)).toEqual(LEFT);
    expect(await checkRun()).toEqual(LEFT);
    expect(entry.checkState).toBe('waiting');
    await wrapAgain();
    expect(await checkRun(EARLIER)).toEqual(LEFT);
    expect(await checkRun()).toEqual({ confirmed: 1, declined: 0, papers: 0, sides: 0, unchecked: 0 });
  });

  it('leaves orders alone in the same way', async () => {
    await add(ALICE, { coins: gold(-18) }, {}, true);
    const entry = await order();
    expect(await shopRun(EARLIER)).toEqual(NONE);
    expect(await shopRun()).toEqual(NONE);
    await wrapAgain();
    expect(await shopRun(EARLIER)).toEqual(NONE);
    expect(await shopRun()).toEqual({ booked: 0, declined: 1 });
    expect(entry.status).toBe('declined');
  });
});
