/**
 * The number of a party storage (plan 06, section 5c): what takes from a
 * storage names the number it was checked against, the route passes it on
 * only in its strict shape, and one refusal leads to one more try.
 */
import type { APIContext } from 'astro';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateRawAesKey } from '../../crypto/aes';
import { HYBRID_WRAPPED_BYTES } from '../../crypto/keyWrap';
import { deriveDmKeypair } from '../../crypto/campaignKeys';
import { generateHybridKeypair, serializePublicKeys } from '../../crypto/hybridKem';
import { generateSigningKeypair, HYBRID_SIGNATURE_BYTES, serializeSigningPrivateKeys } from '../../crypto/signing';
import { GET, POST } from '../../../pages/api/campaigns/[id]/inventory';
import { isLootDistributed, recordFightLoot } from '../distributionLoot';
import { InventoryError, approvePartyRequest, checkTransfer, isStorageChanged, recordInventoryChanges, recordPartyTransfer, sendOnTop, storageCovers, type ChangeDraft, type OpenedEntry } from '../inventoryStore';
import { TRADE_REFUSALS } from '../inventoryWire';
import { defaultCurrencyBook } from '../currency';

const database = vi.hoisted(() => ({ calls: [] as string[], rpc: vi.fn(), table: vi.fn() }));
const id = (value: number) => `00000000-0000-7000-8000-${String(value).padStart(12, '0')}`;
const [CAMPAIGN, CHARACTER, CHEST, OTHER_CHEST, ME, REQUEST] = [1, 2, 3, 4, 5, 6].map(id);

vi.mock('../../characters/server', async (original) => ({
  ...(await original<object>()),
  characterRequest: async () => ({
    locale: 'en',
    userId: '00000000-0000-7000-8000-000000000005',
    supabase: {
      rpc: database.rpc,
      from: (table: string) => {
        const query: Record<string, unknown> = {
          maybeSingle: async () => ({ data: null, error: null }),
          then: (done: (answer: unknown) => unknown) => {
            database.calls.push(table);
            return Promise.resolve({ data: [], error: null }).then(done);
          },
        };
        for (const name of ['select', 'eq', 'in', 'is', 'not', 'order', 'range']) query[name] = () => query;
        return query;
      },
    },
  }),
}));

const changed = () => new InventoryError(409, 'changed', 'storage_changed');
const refusal = () => new Response(JSON.stringify({ success: false, error: 'changed', code: 'storage_changed' }), { status: 409 });

beforeEach(() => {
  database.calls = [];
  database.rpc.mockReset().mockImplementation(async (name: string) => {
    database.calls.push(name);
    return { data: name === 'party_storage_counts' ? [{ party_id: CHEST, changes: 7 }, { party_id: OTHER_CHEST, changes: null }] : name === 'record_party_transfer' ? REQUEST : [], error: null };
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('sending on top of a storage', () => {
  it('sends once when nothing changed', async () => {
    const [send, again] = [vi.fn(async () => undefined), vi.fn(async () => 2)];
    await expect(sendOnTop(1, send, again)).resolves.toBe(true);
    expect(send.mock.calls).toEqual([[1]]);
    expect(again).not.toHaveBeenCalled();
  });

  it('checks anew after a change and sends the new state', async () => {
    const send = vi.fn(async (state: number) => {
      if (state === 1) throw changed();
    });
    await expect(sendOnTop(1, send, async () => 2)).resolves.toBe(true);
    expect(send.mock.calls).toEqual([[1], [2]]);
  });

  it('sends nothing more when the storage no longer holds it, or for any other failure', async () => {
    const send = vi.fn(async () => Promise.reject(changed()));
    await expect(sendOnTop(1, send, async () => null)).resolves.toBe(false);
    expect(send).toHaveBeenCalledTimes(1);
    const again = vi.fn(async () => 2);
    await expect(sendOnTop(1, async () => Promise.reject(new InventoryError(409, 'other')), again)).rejects.toThrow('other');
    expect(again).not.toHaveBeenCalled();
  });

  it('gives up after the second refusal', async () => {
    const send = vi.fn(async () => Promise.reject(changed()));
    expect(isStorageChanged(await sendOnTop(1, send, async () => 2).catch((err: unknown) => err))).toBe(true);
    expect(send).toHaveBeenCalledTimes(2);
  });
});

describe('the loot of a fight', () => {
  const [FIGHT, FIRST, SECOND] = [30, 31, 32].map(id);
  const context = (body: unknown) => ({ params: { id: CAMPAIGN }, request: new Request('http://localhost/', { method: 'POST', body: JSON.stringify(body) }) }) as unknown as APIContext;
  const loot = { encounterId: FIGHT, known: null, distributionId: FIRST, entries: [] };

  it('goes out with the distribution known, also for Experience Points alone', async () => {
    expect((await POST(context({ loot }))).status).toBe(200);
    expect((await POST(context({ loot: { ...loot, known: FIRST, distributionId: SECOND } }))).status).toBe(200);
    const base = { p_campaign_id: CAMPAIGN, p_encounter_id: FIGHT, p_entries: [] };
    expect(database.rpc.mock.calls).toEqual([
      ['distribute_encounter_loot', { ...base, p_distribution_id: FIRST }],
      ['distribute_encounter_loot', { ...base, p_distribution_id: SECOND, p_known: FIRST }],
    ]);
  });

  it('is refused in any other shape', async () => {
    for (const wrong of [{ ...loot, encounterId: 'x' }, { ...loot, known: undefined }, { ...loot, distributionId: null }, { ...loot, entries: [{}] }, { ...loot, seen: {} }, null]) expect((await POST(context({ loot: wrong }))).status).toBe(400);
    expect((await POST(context({ loot, entries: [] }))).status).toBe(400);
    expect(database.rpc).not.toHaveBeenCalled();
  });

  it('tells the page when another device was first', async () => {
    database.rpc.mockResolvedValue({ data: null, error: { code: '40001', message: 'x', details: 'loot_distributed' } });
    const answer = await POST(context({ loot }));
    expect([answer.status, ((await answer.clone().json()) as { code: string }).code]).toEqual([409, 'loot_distributed']);
    vi.stubGlobal('fetch', vi.fn(async () => answer));
    const err: unknown = await recordFightLoot(CAMPAIGN, { dmKeypair: {} } as never, { userId: ME } as never, { owners: {}, members: {} }, { id: FIGHT, known: null }, [], FIRST).catch((reason: unknown) => reason);
    expect([isLootDistributed(err), isStorageChanged(err)]).toEqual([true, false]);
  });
});

describe('what the browser names', () => {
  async function setup() {
    const bodies: Record<string, unknown>[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)) as Record<string, unknown>);
      return new Response(JSON.stringify({ success: true, ids: [], distributionId: REQUEST }), { status: 200 });
    }));
    const dmKey = generateRawAesKey();
    const keys = { campaignId: CAMPAIGN, keys: { dm: { key: dmKey, version: 1 } }, dmKeypair: await deriveDmKeypair(dmKey, CAMPAIGN, 1) } as never;
    const identity = { userId: ME, signingKeys: serializeSigningPrivateKeys(generateSigningKeypair()) } as never;
    const person = { id: ME, publicKeys: serializePublicKeys(generateHybridKeypair()) };
    const recipients = { owners: { [CHARACTER]: person }, members: { [CHEST]: [person], [OTHER_CHEST]: [person] } };
    return { bodies, keys, identity, recipients };
  }
  const draft = (partyId: string, quantity: number): ChangeDraft => ({ id: id(20), partyId, coins: {}, items: [{ name: 'Rope', quantity }], reason: '' });

  it('is the number of each storage something is taken from, not of one that receives', async () => {
    const { bodies, keys, identity, recipients } = await setup();
    const numbers = { ...recipients, storageChanges: { [CHEST]: 7, [OTHER_CHEST]: 9 } };
    await recordInventoryChanges(CAMPAIGN, keys, identity, numbers, [draft(CHEST, -1), draft(OTHER_CHEST, 1)], null);
    await recordInventoryChanges(CAMPAIGN, keys, identity, numbers, [draft(OTHER_CHEST, 1)], null);
    expect(bodies.map((body) => body.seen)).toEqual([{ [CHEST]: 7 }, undefined]);
  });

  it('is the number of the storage a leader hands out from, and without one nothing goes out', async () => {
    const { bodies, keys, identity, recipients } = await setup();
    const parts = [{ characterId: CHARACTER, coins: {}, items: [{ name: 'Rope', quantity: 1 }] }];
    const hand = (kind: 'leader' | 'withdrawal', storageChanges?: Record<string, number>) => recordPartyTransfer(CAMPAIGN, keys, identity, { ...recipients, storageChanges }, CHEST, kind, parts, '');
    await expect(hand('leader', {})).rejects.toThrow('storage-incomplete');
    expect(bodies).toHaveLength(0);
    await hand('leader', { [CHEST]: 0 });
    await hand('withdrawal', { [CHEST]: 0 });
    expect(bodies.map((body) => (body.transfer as { seen?: number }).seen)).toEqual([0, undefined]);
  });

  it('knows the refusal by its code', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => refusal()));
    expect(isStorageChanged(await approvePartyRequest(CAMPAIGN, REQUEST, 7).catch((err: unknown) => err))).toBe(true);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ success: false, error: 'x' }), { status: 409 })));
    expect(isStorageChanged(await approvePartyRequest(CAMPAIGN, REQUEST, 7).catch((err: unknown) => err))).toBe(false);
  });
});

describe('storageCovers', () => {
  const entry = (quantity: number): OpenedEntry =>
    ({
      entry: { id: id(30), characterId: null, partyId: CHEST, authorId: ME, authorRole: 'dm', status: 'applied', distributionId: null, decidedBy: null, checkState: null },
      change: { v: 2, id: id(30), partyId: CHEST, coins: {}, items: [{ name: 'Rope', quantity }], reason: '' },
    }) as unknown as OpenedEntry;

  it('counts over everybody who gets something', () => {
    const rope = { coins: {}, items: [{ name: 'Rope', quantity: 1 }] };
    expect(storageCovers([entry(2)], CHEST, [rope, rope], defaultCurrencyBook(), null)).toBe(true);
    expect(storageCovers([entry(1)], CHEST, [rope, rope], defaultCurrencyBook(), null)).toBe(false);
    expect(storageCovers([entry(2)], OTHER_CHEST, [rope], defaultCurrencyBook(), null)).toBe(false);
  });
});

describe('the route', () => {
  const context = (init: { query?: string; body?: unknown }) => {
    const url = new URL(`https://realm.test/api/campaigns/${CAMPAIGN}/inventory${init.query ?? ''}`);
    const request = new Request(url, init.body === undefined ? {} : { method: 'POST', body: JSON.stringify(init.body), headers: { 'Content-Type': 'application/json' } });
    return { url, request, params: { id: CAMPAIGN }, locals: { locale: 'en' } } as unknown as APIContext;
  };
  const post = async (body: unknown) => {
    const response = await POST(context({ body }));
    return { status: response.status, body: (await response.json()) as Record<string, unknown> };
  };
  const wrap = Buffer.alloc(HYBRID_WRAPPED_BYTES).toString('base64');
  const sealed = { dmKeyVersion: 1, dmWrappedKey: wrap, iv: Buffer.alloc(12).toString('base64'), ciphertext: Buffer.alloc(1024).toString('base64'), signature: Buffer.alloc(HYBRID_SIGNATURE_BYTES).toString('base64') };
  const chest = { ...sealed, partyId: CHEST, recipients: [{ userId: ME, wrappedKey: wrap }] };
  const side = { ...sealed, characterId: CHARACTER, ownerWrappedKey: wrap };

  it('answers the numbers it read before the entries, and none for a storage the caller can’t read in full', async () => {
    const response = await GET(context({ query: `?parties=${CHEST},${OTHER_CHEST}` }));
    expect(((await response.json()) as Record<string, unknown>).storageChanges).toEqual({ [CHEST]: 7 });
    expect(database.calls.indexOf('party_storage_counts')).toBeGreaterThanOrEqual(0);
    expect(database.calls.indexOf('party_storage_counts')).toBeLessThan(database.calls.indexOf('campaign_inventory_parties'));
  });

  it('passes the number on', async () => {
    expect((await post({ decide: { distributionId: REQUEST, decision: 'applied', seen: 0 } })).status).toBe(200);
    expect(database.rpc).toHaveBeenLastCalledWith('decide_party_request', { p_distribution_id: REQUEST, p_decision: 'applied', p_seen: 0 });
    expect((await post({ transfer: { partyId: CHEST, kind: 'leader', entries: [chest, side], seen: 3 } })).status).toBe(200);
    expect(database.rpc.mock.lastCall?.[1]).toMatchObject({ p_seen: 3 });
    expect((await post({ distributionId: null, entries: [chest, side], seen: { [CHEST]: 3 } })).status).toBe(200);
    expect(database.rpc.mock.lastCall?.[1]).toMatchObject({ p_seen: { [CHEST]: 3 } });
  });

  it('still takes what the release before sends', async () => {
    expect((await post({ decide: { distributionId: REQUEST, decision: 'applied' } })).status).toBe(200);
    expect((await post({ distributionId: null, entries: [chest] })).status).toBe(200);
    expect(database.rpc.mock.lastCall?.[1]).not.toHaveProperty('p_seen');
  });

  it.each(TRADE_REFUSALS)('tells the page why a trade was refused: %s', async (details) => {
    database.rpc.mockResolvedValueOnce({ data: null, error: { code: '40001', message: 'x', details } });
    const answer = await POST(context({ body: { checkTransfer: { distributionId: REQUEST, confirmed: true } } }));
    vi.stubGlobal('fetch', vi.fn(async () => answer));
    await expect(checkTransfer(CAMPAIGN, REQUEST, true)).rejects.toMatchObject({ status: 409, code: details });
  });

  it('refuses numbers in any other shape', async () => {
    const wrong = [
      ...[-1, 1.5, '3', null, 1_000_000_000].map((seen) => ({ decide: { distributionId: REQUEST, decision: 'applied', seen } })),
      { decide: { distributionId: REQUEST, decision: 'declined', seen: 3 } },
      { decide: { distributionId: REQUEST, decision: 'applied', extra: 1 } },
      { transfer: { partyId: CHEST, kind: 'deposit', entries: [chest, side], seen: 3 } },
      { distributionId: null, entries: [chest], seen: { [OTHER_CHEST]: 3 } },
      { distributionId: null, entries: [side], seen: { [CHARACTER]: 3 } },
      { distributionId: null, entries: [chest], seen: { [CHEST]: '3' } },
      { distributionId: null, entries: [chest], seen: [3] },
    ];
    for (const body of wrong) expect((await post(body)).status, JSON.stringify(body).slice(0, 120)).toBe(400);
    expect(database.rpc).not.toHaveBeenCalled();
  });

  it('names the refusal so that the browser looks again', async () => {
    database.rpc.mockResolvedValue({ data: null, error: { code: '40001', message: 'x', details: 'storage_changed' } });
    expect(await post({ decide: { distributionId: REQUEST, decision: 'applied', seen: 1 } })).toMatchObject({ status: 409, body: { success: false, code: 'storage_changed' } });
    database.rpc.mockResolvedValue({ data: null, error: { code: '40001', message: 'x', details: 'other' } });
    expect((await post({ decide: { distributionId: REQUEST, decision: 'applied', seen: 1 } })).body).not.toHaveProperty('code');
  });
});
