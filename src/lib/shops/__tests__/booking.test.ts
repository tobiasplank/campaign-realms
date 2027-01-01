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

const { SHOP, SECRET, LINE, CHARACTER, ORDER, PAPER, DOCUMENT, TEXT, PLAYER, PARTY, world } = vi.hoisted(() => ({
  SHOP: '01900000-0000-7000-8000-0000000000f1',
  SECRET: '01900000-0000-7000-8000-0000000000f2',
  LINE: '01900000-0000-7000-8000-000000000001',
  CHARACTER: '01900000-0000-7000-8000-0000000000c1',
  ORDER: '01900000-0000-7000-8000-0000000000e1',
  PAPER: '01900000-0000-7000-8000-0000000000b1',
  DOCUMENT: '01900000-0000-7000-8000-0000000000b2',
  TEXT: '01900000-0000-7000-8000-0000000000b3',
  PLAYER: '01900000-0000-7000-8000-0000000000a1',
  PARTY: '01900000-0000-7000-8000-0000000000a2',
  world: { keyVersion: 1 as number | null, ref: '', status: 'pending', decisions: [] as string[], entries: [] as unknown[], ledger: [] as unknown[], request: null as object | null, stages: null as object | null, rows: new Map<string, { kind: string; payload: unknown; version: number }>(), library: async (): Promise<{ entries: unknown[] }> => ({ entries: [] }), paper: { there: true, holder: null as string | null, cover: 'To Reeve', open: true, trusted: true, more: [] as string[], given: [] as string[], size: 0 }, wax: [] as string[] },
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
// The document behind the paper of the shop, and who holds it; what is read off it is not replaced
vi.mock('../../documents/shopPapers', async (original) => {
  const holderOf = (id: string) => (id === DOCUMENT ? world.paper.holder : world.paper.given.includes(id) ? PLAYER : null);
  const rowOf = (id: string) => ({ visibility: holderOf(id) ? 'selected' : 'gm', grants: holderOf(id) ? [{ recipientKind: 'user', recipientId: holderOf(id) }] : [], envelope: { ct: ' '.repeat(world.paper.size) } });
  const document = (id: string) => ({
    id,
    payload: { kind: 'letter', cover: world.paper.cover, seal: 'red', textId: TEXT },
    record: rowOf(id),
    seal: null,
    place: null,
    inside: world.paper.open ? { state: 'open', row: { record: rowOf(id) } } : { state: 'unreadable' },
  });
  const publicKeys = {};
  return {
    ...(await original<object>()),
    loadPaperStore: async () => ({
      documents: (world.paper.there ? [DOCUMENT, ...world.paper.more] : []).map(document),
      known: new Set(world.paper.there ? [DOCUMENT, ...world.paper.more] : []),
      recipients: { characters: [{ characterId: CHARACTER, ownerId: PLAYER }], memberships: [{ partyId: PARTY, characterId: CHARACTER, status: 'active' }], publicKeys: world.paper.trusted ? [{ userId: PLAYER, publicKeys }] : [] },
    }),
    sealPaper: async (_campaign: string, { document: { id }, to, receivers }: { document: { id: string }; to: string | null; receivers: { userId: string }[] }) => ({ rows: { id, to, holder: receivers[0]?.userId ?? null }, saved: [] }),
    closeWax: async (_campaign: string, targets: { to: string | null }[]) => void world.wax.push(...targets.flatMap(({ to }) => to ?? [])),
  };
});
vi.mock('../../campaign/parties', async (original) => ({ ...(await original<object>()), fetchMemberships: async () => [] }));
vi.mock('../../items/conditionStore', () => ({ loadConditionSettings: async () => ({ settings: world.stages }) }));
vi.mock('../../characters/client', () => ({ fetchCampaignRecords: async () => [{ id: CHARACTER }] }));
vi.mock('../../srd/wizardSources', () => ({ loadWizardSources: async () => [] }));
vi.mock('../../campaign/startingEquipment', () => ({ loadCharacterBases: async () => new Map([[CHARACTER, { equipment: { items: [], coins: { [`${STANDARD_CURRENCY}:gp`]: 50 } }, gifts: [], incomplete: false }]]) }));
vi.mock('../../campaign/inventory', async (original) => ({ ...(await original<object>()), holdingsCover: () => true, applyInventoryChanges: (base: unknown) => base }));

const { decideShopOrder, loadDecisionRequests, missingFrom, PaperMovedError, previewUndo, processShopRequests, undoShopTrade, updateShop } = await import('../index');
const { plunderPapers } = await import('../plunderPapers');
const { bookLoot, claimLoot } = await import('../../items/lootBooking');

const keys = { dmKeypair: {}, keys: { campaign: {}, dm: {} } } as unknown as CampaignKeys;
const identity = {} as Identity;
const run = () => processShopRequests('campaign', keys, identity);
const stock = () => (world.rows.get(SHOP)!.payload as ShopPayload).stock[0].quantity;
const journal = () => (world.rows.get(SECRET)!.payload as ShopSecretPayload).journal;

/** public.save_shop_rows: the decision first, then the rows; one refusal stores nothing */
function storeRows({ rows, order, entry, papers = [] }: { rows: { id: string; payload: unknown; version: number }[]; order?: { decision: string }; entry?: unknown; papers?: { id: string; to: string | null; holder: string | null }[] }): Response {
  beforeStore();
  if (order && world.status !== 'pending') return Response.json({ success: false, code: 'request_decided' }, { status: 404 });
  if (rows.some((row) => world.rows.get(row.id)!.version !== row.version)) return Response.json({ success: false }, { status: 409 });
  // Like the database: an entry has to be sealed for the current DM key
  if (entry && (entry as { dmKeyVersion: number }).dmKeyVersion !== (world.keyVersion ?? 2)) return Response.json({ success: false }, { status: 409 });
  // A paper somebody else got meanwhile keeps everything from being stored
  if (papers.some(({ id, to }) => !world.paper.there || (id === DOCUMENT && to !== null && world.paper.holder !== null))) return Response.json({ success: false }, { status: 409 });
  for (const { id, holder } of papers) {
    if (id === DOCUMENT) world.paper.holder = holder;
    else world.paper.given.push(id);
  }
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
  world.paper = { there: true, holder: null, cover: 'To Reeve', open: true, trusted: true, more: [], given: [], size: 0 };
  world.wax = [];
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

describe('variants of SRD items', () => {
  const ID = '01900000-0000-7000-8000-0000000000d1';
  const variant = (slug: string, data: object, visibility = 'party') => {
    world.library = async () => ({
      entries: [{ id: ID, kind: 'item', visibility, handle: { revision: 1 }, payload: { name: { en: 'Our own' }, data } }],
      ruleset: { manifest: { overrides: { [`srd:item:${slug}`]: ID }, excluded: [], characterOptions: {} } },
    });
  };
  const gold = (amount: number) => ({ [`${STANDARD_CURRENCY}:gp`]: amount });
  const longswordAt = async (cost: number) => {
    const { srd } = await import('../../rules/srd521/__tests__/fixtures');
    return { ...srd.get('item', 'longsword')!.data, cost };
  };
  const shopWith = (changes: object) => world.rows.set(SHOP, { kind: 'shop', version: 1, payload: { ...(world.rows.get(SHOP)!.payload as ShopPayload), ...changes } });

  it('are bought at their own price, and an order at the old one is declined without booking', async () => {
    variant('longsword', await longswordAt(2000));
    expect(await run()).toEqual({ booked: 0, declined: 1 });
    expect([stock(), journal()[0].reason]).toEqual([2, 'price']);
    world.status = 'pending';
    world.request = { coins: gold(-20) };
    expect(await run()).toEqual({ booked: 1, declined: 0 });
    expect(stock()).toBe(1);
  });

  it('are sold at their own price', async () => {
    variant('longsword', await longswordAt(2000));
    shopWith({ buyback: 50, services: { buys: ['weapon'], repairs: [] } });
    const sale = (amount: number) => ({ coins: gold(amount), items: [{ ref: world.ref, quantity: -1 }], shop: { id: SHOP, order: { buy: [], sell: [{ ref: world.ref, quantity: 1 }], haggle: {} } } });
    world.request = sale(10);
    expect(await run()).toEqual({ booked: 1, declined: 0 });
  });

  it('leave the price a shop set for its goods alone', async () => {
    variant('longsword', await longswordAt(2000));
    shopWith({ stock: [{ id: LINE, ref: world.ref, quantity: 2, price: 1500 }] });
    expect(await run()).toEqual({ booked: 1, declined: 0 });
  });

  it('that not everybody reads leave the original in place', async () => {
    variant('longsword', await longswordAt(2000), 'gm');
    expect(await run()).toEqual({ booked: 1, declined: 0 });
  });

  it('keep an order waiting while their key is missing, or nobody knows whether there are any', async () => {
    const open = { entries: [], ruleset: { manifest: { overrides: { 'srd:item:longsword': ID }, excluded: [], characterOptions: {} } } };
    world.library = async () => ({ ...open, unreadable: [{ id: ID, kind: 'item', reason: 'no-key' }] });
    expect(await run()).toEqual({ booked: 0, declined: 0 });
    world.library = async () => Promise.reject(new Error('offline'));
    expect(await run()).toEqual({ booked: 0, declined: 0 });
    expect(world.decisions).toEqual([]);
    // A damaged one never opens: the original stays in use, as on the sheet
    world.library = async () => ({ ...open, unreadable: [{ id: ID, kind: 'item', reason: 'damaged' }] });
    expect(await run()).toEqual({ booked: 1, declined: 0 });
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

describe('a paper in a shop', () => {
  const GP = `${STANDARD_CURRENCY}:gp`;
  const letter = { id: PAPER, look: { kind: 'letter' as const, cover: 'To Reeve', seal: 'red' as const, sealed: true as const }, price: 1500 };
  const shop = () => world.rows.get(SHOP)!.payload as ShopPayload;
  const secret = () => world.rows.get(SECRET)!.payload as ShopSecretPayload;
  const put = (papers = [letter], documents: Record<string, string> = { [PAPER]: DOCUMENT }) => {
    world.rows.set(SHOP, { kind: 'shop', version: 1, payload: { ...emptyShop('Smithy'), papers } });
    world.rows.set(SECRET, { kind: 'shop_secret', version: 1, payload: { ...emptyShopSecret(SHOP), cash: 0, papers: documents } });
  };
  beforeEach(() => {
    world.request = { coins: { [GP]: -15 }, items: [], shop: { id: SHOP, order: { buy: [], sell: [], papers: [PAPER], haggle: {} } } };
    put();
  });
  const undo = async () => undoShopTrade('campaign', SHOP, journal()[0], (await previewUndo('campaign', keys, identity, CHARACTER, journal()[0]))!, false, keys, identity);
  /** The booked order as the ledger shows it to the undo */
  const inLedger = () => {
    world.ledger = [{ id: ORDER, distributionId: ORDER, characterId: CHARACTER, status: 'applied' }];
  };

  it('goes to its customer in the same step as the coins, with its wax closed', async () => {
    expect(await run()).toEqual({ booked: 1, declined: 0 });
    expect([world.paper.holder, world.wax]).toEqual([PLAYER, [`c:${CHARACTER}`]]);
    expect([shop().papers, secret().papers, secret().cash]).toEqual([undefined, undefined, 1500]);
    expect(journal()).toMatchObject([{ status: 'booked', total: 1500, papers: [{ id: PAPER, documentId: DOCUMENT, price: 1500, base: 1500 }] }]);
  });

  it('goes to nobody when the order costs more than its coins', async () => {
    world.request = { ...world.request, coins: { [GP]: -1 } };
    expect(await run()).toEqual({ booked: 0, declined: 1 });
    expect([world.paper.holder, world.wax, shop().papers]).toEqual([null, [], [letter]]);
  });

  it('is declined and leaves the shelf when somebody else has it or it was deleted', async () => {
    for (const change of [{ holder: PARTY }, { there: false }]) {
      world.status = 'pending';
      world.paper = { ...world.paper, there: true, holder: null, ...change };
      put();
      expect(await run()).toEqual({ booked: 0, declined: 1 });
      expect([shop().papers, secret().papers, secret().cash, journal()[0].reason]).toEqual([undefined, undefined, 0, 'paper-gone']);
    }
  });

  it('is declined when it was given away in the very moment of booking', async () => {
    beforeStore = () => {
      world.paper.holder = PARTY;
    };
    expect(await run()).toEqual({ booked: 0, declined: 1 });
    expect([world.paper.holder, secret().cash, journal()[0].reason]).toEqual([PARTY, 0, 'paper-gone']);
  });

  it('that looks different is declined and shown anew under another id', async () => {
    world.paper.cover = 'To the Baron';
    expect(await run()).toEqual({ booked: 0, declined: 1 });
    const [now] = shop().papers!;
    expect(now).toMatchObject({ look: { cover: 'To the Baron' }, price: 1500 });
    expect(now.id).not.toBe(PAPER);
    expect([secret().papers, journal()[0].reason]).toEqual([{ [now.id]: DOCUMENT }, 'paper-changed']);
  });

  it('without a document behind it is never paid for', async () => {
    put([letter], {});
    expect(await run()).toEqual({ booked: 0, declined: 1 });
    expect([shop().papers, journal()[0].reason]).toEqual([undefined, 'paper-gone']);
  });

  it('waits while it can not be opened or its customer has no trusted key, and a DM may decline', async () => {
    for (const change of [{ open: false }, { trusted: false }]) {
      world.paper = { ...world.paper, open: true, trusted: true, ...change };
      expect(await run()).toEqual({ booked: 0, declined: 0 });
      expect(await decideShopOrder('campaign', keys, identity, ORDER, true)).toBe('waiting');
      expect(await loadDecisionRequests('campaign', keys, identity)).toMatchObject([{ unchecked: 'papers', priced: { papers: [{ id: PAPER }] } }]);
    }
    expect(await decideShopOrder('campaign', keys, identity, ORDER, false)).toBe('declined');
    expect([world.paper.holder, shop().papers]).toEqual([null, [letter]]);
  });

  it('comes back to the shelf with the money, under another id', async () => {
    await run();
    inLedger();
    await undo();
    const [back] = shop().papers!;
    expect([world.paper.holder, back.price, back.look, secret().papers, secret().cash]).toEqual([null, 1500, letter.look, { [back.id]: DOCUMENT }, 0]);
    expect(back.id).not.toBe(PAPER);
    expect(world.entries).toMatchObject([{ coins: { [GP]: 15 }, items: [] }]);
  });

  it('stays where it went, and only the money comes back', async () => {
    await run();
    inLedger();
    world.paper.holder = PARTY;
    expect(await previewUndo('campaign', keys, identity, CHARACTER, journal()[0])).toMatchObject({ papersGone: true });
    await undo();
    expect([world.paper.holder, shop().papers, journal()[0].status]).toEqual([PARTY, undefined, 'undone']);
  });

  it('that leaves after the look keeps the undo from booking anything', async () => {
    await run();
    inLedger();
    const preview = (await previewUndo('campaign', keys, identity, CHARACTER, journal()[0]))!;
    world.paper.holder = PARTY;
    await expect(undoShopTrade('campaign', SHOP, journal()[0], preview, false, keys, identity)).rejects.toBeInstanceOf(PaperMovedError);
    expect([journal()[0].status, world.entries]).toEqual(['booked', []]);
  });

  it('that cost nothing comes back without an entry in the ledger', async () => {
    world.request = { ...world.request, coins: {} };
    put([{ ...letter, price: 0 }]);
    expect(await run()).toEqual({ booked: 1, declined: 0 });
    inLedger();
    await undo();
    expect([world.entries, journal()[0].status, shop().papers?.length]).toEqual([[], 'undone', 1]);
  });

  describe('that is plundered', () => {
    const OTHER = '01900000-0000-7000-8000-0000000000b9';

    it('goes to a chest and is noted once; an order for it is declined without taking money', async () => {
      expect(await plunderPapers('campaign', SHOP, [{ id: PAPER, to: `p:${PARTY}` }], keys, identity)).toEqual({ given: [PAPER], gone: [], left: [], unsure: [] });
      expect([world.paper.holder, shop().papers, secret().papers]).toEqual([PLAYER, undefined, undefined]);
      expect(secret().plundered).toMatchObject([{ papers: [{ id: PAPER, documentId: DOCUMENT, to: `p:${PARTY}` }] }]);
      expect(await run()).toEqual({ booked: 0, declined: 1 });
      expect([journal()[0].reason, secret().cash]).toEqual(['paper-gone', 0]);
    });

    it('goes once when it was sold meanwhile or lies on the shelf twice', async () => {
      put([letter, { ...letter, id: OTHER }], { [PAPER]: DOCUMENT, [OTHER]: DOCUMENT });
      const targets = [PAPER, OTHER].map((id) => ({ id, to: `c:${CHARACTER}` }));
      expect(await plunderPapers('campaign', SHOP, targets, keys, identity)).toEqual({ given: [PAPER], gone: [OTHER], left: [], unsure: [] });
      expect(await plunderPapers('campaign', SHOP, targets, keys, identity)).toEqual({ given: [], gone: [PAPER, OTHER], left: [], unsure: [] });
      expect(secret().plundered).toHaveLength(1);
    });

    it('goes in several requests when it is large, each after the wait the server asks for, and is noted as one plundering', async () => {
      const second = '01900000-0000-7000-8000-0000000000ba';
      world.paper = { ...world.paper, more: [second], size: 700_000 };
      put([letter, { ...letter, id: OTHER }], { [PAPER]: DOCUMENT, [OTHER]: second });
      let requests = 0;
      const send = globalThis.fetch;
      vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
        // A row of a shop is stored at most once a second
        if (url.endsWith('/shop-rows') && ++requests === 2) return Response.json({ success: false }, { status: 429 });
        return send(url, init);
      });
      expect(await plunderPapers('campaign', SHOP, [PAPER, OTHER].map((id) => ({ id, to: `p:${PARTY}` })), keys, identity)).toEqual({ given: [PAPER, OTHER], gone: [], left: [], unsure: [] });
      expect(requests).toBe(3);
      expect(secret().plundered).toMatchObject([{ papers: [{ id: PAPER }, { id: OTHER }] }]);
      expect([shop().papers, world.paper.holder, world.paper.given]).toEqual([undefined, PLAYER, [second]]);
      // Really waits for the second the server asks for
    }, 30_000);

    it('stays on the shelf when the connection breaks or its receiver has no key', async () => {
      online = false;
      beforeStore = () => {
        throw new TypeError('offline');
      };
      expect(await plunderPapers('campaign', SHOP, [{ id: PAPER, to: `p:${PARTY}` }], keys, identity)).toEqual({ given: [], gone: [], left: [PAPER], unsure: [] });
      online = true;
      beforeStore = () => undefined;
      world.paper.trusted = false;
      expect(await plunderPapers('campaign', SHOP, [{ id: PAPER, to: `p:${PARTY}` }], keys, identity)).toEqual({ given: [], gone: [], left: [PAPER], unsure: [] });
      expect([shop().papers, secret().plundered, world.paper.holder]).toEqual([[letter], undefined, null]);
    });

    it('counts as given when only the answer was lost, and as unknown when nothing can be read', async () => {
      const send = globalThis.fetch;
      let readable = true;
      vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
        const answer = await send(url, init);
        if (!url.endsWith('/shop-rows')) return answer;
        // Without rows the shop can't be read again either
        if (!readable) world.rows = null as never;
        throw new TypeError('offline');
      });
      expect(await plunderPapers('campaign', SHOP, [{ id: PAPER, to: `p:${PARTY}` }], keys, identity)).toEqual({ given: [PAPER], gone: [], left: [], unsure: [] });
      put([letter]);
      world.paper.holder = null;
      readable = false;
      expect(await plunderPapers('campaign', SHOP, [{ id: PAPER, to: `p:${PARTY}` }], keys, identity)).toEqual({ given: [], gone: [], left: [], unsure: [PAPER] });
    });
  });
});

describe('goods two DM roles hand out', () => {
  const booking = { kind: 'shop' as const, shopId: SHOP };
  const coins = { gp: 1, sp: 2 };
  const goods = () => ({ items: [{ ref: world.ref, quantity: 2 }], coins });
  const claim = (n: number, force = false) => claimLoot('campaign', booking, goods(), `01900000-0000-7000-8000-0000000000${n}`, force, keys, identity);
  const empty = () => bookLoot('campaign', booking, [], keys, identity, []);
  const secret = () => world.rows.get(SECRET)!.payload as ShopSecretPayload;
  beforeEach(() => {
    world.rows.set(SECRET, { kind: 'shop_secret', version: 1, payload: { ...emptyShopSecret(SHOP), cash: 120 } });
  });

  it('belong to the first of them, who may try again', async () => {
    expect(await claim(70)).toBe('claimed');
    expect(await claim(70)).toBe('claimed');
    expect(await claim(71)).toBe('started');
    // Nothing leaves the shop before it is given
    expect([stock(), secret().cash]).toEqual([2, 120]);
    await empty();
    expect([stock(), secret().cash]).toEqual([0, 0]);
    expect(secret()).not.toHaveProperty('plundering');
    expect(await claim(71)).toBe('paid');
    expect(await claim(70)).toBe('paid');
  });

  it('belong to one of them when both begin at once', async () => {
    let first = true;
    beforeStore = () => {
      if (!first) return;
      first = false;
      const row = world.rows.get(SECRET)!;
      world.rows.set(SECRET, { ...row, version: row.version + 1, payload: { ...(row.payload as object), plundering: '01900000-0000-7000-8000-000000000071' } });
    };
    expect(await claim(70)).toBe('started');
  });

  it('can be taken over after a distribution that broke off, which is asked about again then', async () => {
    await claim(70);
    expect(await claim(71, true)).toBe('claimed');
    expect(await claim(70)).toBe('started');
  });

  it('are asked about when a customer bought some of them, or the shop is gone', async () => {
    expect(await run()).toEqual({ booked: 1, declined: 0 });
    expect(await claim(70)).toBe('paid');
    expect(await claim(70, true)).toBe('claimed');
    world.rows.clear();
    expect(await claim(71)).toBe('paid');
  });

  it('need no claim when there are papers only', async () => {
    const rows = JSON.stringify([...world.rows]);
    expect(await claimLoot('campaign', { ...booking, papersOnly: true }, {}, ORDER, false, keys, identity)).toBe('claimed');
    expect(JSON.stringify([...world.rows])).toBe(rows);
  });
});
