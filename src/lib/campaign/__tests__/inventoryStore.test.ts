/**
 * Opening inventory entries as a DM reader (audit fix plan WP-05b, F-A5-3):
 * entries whose DM wrap a reader replaced with a wrong one are reported, so
 * their readers wrap them again; a broken signature is not.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateRawAesKey } from '../../crypto/aes';
import { deriveDmKeypair } from '../../crypto/campaignKeys';
import { generateHybridKeypair, serializePublicKeys } from '../../crypto/hybridKem';
import { hashMessage } from '../../crypto/formerMembers';
import { inventoryMessage, sealInventoryChange, wrapInventoryKeyFor } from '../../crypto/inventory';
import { generateSigningKeypair, serializeSigningPrivateKeys, serializeSigningPublicKeys } from '../../crypto/signing';
import { dropAllShared } from '../../api/shared';
import { fetchInventory, isBrokenDmWrap, InventoryError, isTooLarge, lockedChest, openInventory, recordInventoryChanges, unconfirmedOf } from '../inventoryStore';
import type { InventoryResponse, StoredInventoryEntry } from '../inventoryWire';

const CAMPAIGN = '01a240e4-26d7-79b3-b850-bfdd13a7bc1d';
const CHARACTER = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const AUTHOR = '2d834a32-df03-447e-9e1b-435f9c273ab4';
const ids = ['01a25000-0000-7000-8000-000000000001', '01a25000-0000-7000-8000-000000000002', '01a25000-0000-7000-8000-000000000003'];

afterEach(() => vi.unstubAllGlobals());

async function setup() {
  const dmKey = generateRawAesKey();
  const dmKeypair = await deriveDmKeypair(dmKey, CAMPAIGN, 2);
  const signer = generateSigningKeypair();
  const ctx = { campaignId: CAMPAIGN, holder: CHARACTER };
  const stored = async (id: string, mode: 'good' | 'wrong-key' | 'bad-signature'): Promise<StoredInventoryEntry> => {
    const key = generateRawAesKey();
    const sealed = await sealInventoryChange(key, ctx, { v: 2, id, characterId: CHARACTER, coins: { 'srd:gp': 1 }, items: [], reason: '' }, serializeSigningPrivateKeys(signer));
    // A wrap for the DM key that holds another entry key: what a reader could store
    const wrappedFor = mode === 'wrong-key' ? generateRawAesKey() : key;
    return {
      id,
      characterId: CHARACTER,
      partyId: null,
      authorId: AUTHOR,
      authorRole: 'owner',
      status: 'applied',
      distributionId: null,
      dmKeyVersion: 2,
      readerKeyVersion: 1,
      dmWrappedKey: await wrapInventoryKeyFor(wrappedFor, ctx, 'dm', 2, dmKeypair.publicKeys),
      readerWrappedKey: null,
      sealed: mode === 'bad-signature' ? { ...sealed, signature: sealed.signature.replace(/^./, (c) => (c === 'A' ? 'B' : 'A')) } : sealed,
      createdAt: '2026-12-14T10:00:00Z',
      decidedBy: null,
      shopId: null,
      checkState: null,
    };
  };
  const keys = { campaignId: CAMPAIGN, keys: { dm: { key: dmKey, version: 2 } }, dmKeypair } as never;
  return { stored, keys, author: serializeSigningPublicKeys(signer) };
}

describe('fetchInventory', () => {
  it('asks the server for nobody when nobody is named', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(fetchInventory(CAMPAIGN, [], [])).resolves.toEqual({ entries: [], authors: {}, owners: {}, members: {} });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('openInventory as DM reader', () => {
  it('reports entries whose DM wrap is wrong, and names their holders', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ success: true, flagged: 1 }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const { stored, keys, author } = await setup();
    // A wrap for another keypair doesn't open at all
    const foreign = { ...(await stored(ids[2], 'good')), dmWrappedKey: await wrapInventoryKeyFor(generateRawAesKey(), { campaignId: CAMPAIGN, holder: CHARACTER }, 'dm', 2, serializePublicKeys(generateHybridKeypair())) };
    const response: InventoryResponse = {
      entries: [await stored(ids[0], 'good'), await stored(ids[1], 'wrong-key'), foreign],
      authors: { [AUTHOR]: author },
      owners: {},
      members: {},
    };
    const result = await openInventory(CAMPAIGN, response, { kind: 'dm', keys });
    expect(result.entries.map((entry) => entry.entry.id)).toEqual([ids[0]]);
    expect(result.unreadable).toBe(2);
    expect(result.unreadableHolders).toEqual([CHARACTER]);
    // A new wrap will open them
    expect(result.damagedHolders).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [target, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(target).toBe(`/api/campaigns/${CAMPAIGN}/inventory`);
    expect(JSON.parse(String(init.body))).toEqual({ flagDmWraps: { entryIds: [ids[1], ids[2]] } });

    // The same tab reports an entry once
    await openInventory(CAMPAIGN, response, { kind: 'dm', keys });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not report a broken signature', async () => {
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const { stored, keys, author } = await setup();
    const response: InventoryResponse = { entries: [await stored('01a25000-0000-7000-8000-000000000009', 'bad-signature')], authors: { [AUTHOR]: author }, owners: {}, members: {} };
    const result = await openInventory(CAMPAIGN, response, { kind: 'dm', keys });
    expect(result.unreadable).toBe(1);
    expect(result.damagedHolders).toEqual([CHARACTER]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows what nobody confirmed for a former member, but never counts it', async () => {
    const { stored, keys } = await setup();
    const good = await stored('01a25000-0000-7000-8000-00000000000b', 'good');
    const entry: StoredInventoryEntry = {
      ...good,
      sealed: { ...good.sealed, signature: '' },
      origin: { state: 'unconfirmed', campaignId: CAMPAIGN, messageHash: await hashMessage(inventoryMessage({ campaignId: CAMPAIGN, holder: CHARACTER }, good.sealed)), signature: null, by: null },
    };
    const response = (one: StoredInventoryEntry): InventoryResponse => ({ entries: [one], authors: {}, owners: {}, members: {} });
    const result = await openInventory(CAMPAIGN, response(entry), { kind: 'dm', keys });
    expect(result.entries).toEqual([]);
    expect(unconfirmedOf(result.unread).map(({ change }) => change.coins)).toEqual([{ 'srd:gp': 1 }]);
    // Without a word of the server it is a row nobody signed
    const bare = await openInventory(CAMPAIGN, response({ ...entry, id: ids[0], origin: undefined }), { kind: 'dm', keys });
    expect(bare.entries).toEqual([]);
    expect(unconfirmedOf(bare.unread)).toEqual([]);
  });

  it('opens an entry once, and again when its content is another or the keys went', async () => {
    const { stored, keys, author } = await setup();
    const entry = await stored('01a25000-0000-7000-8000-00000000000a', 'good');
    const response: InventoryResponse = { entries: [entry], authors: { [AUTHOR]: author }, owners: {}, members: {} };
    const first = (await openInventory(CAMPAIGN, response, { kind: 'dm', keys })).entries[0];
    // Status comes from the new answer, the change from the first opening
    const second = (await openInventory(CAMPAIGN, { ...response, entries: [{ ...entry, status: 'pending' }] }, { kind: 'dm', keys })).entries[0];
    expect(second.change).toBe(first.change);
    expect(second.entry.status).toBe('pending');
    // A known id doesn't vouch for other content, another holder or another author
    const forged = await stored('01a25000-0000-7000-8000-00000000000a', 'bad-signature');
    expect((await openInventory(CAMPAIGN, { ...response, entries: [forged] }, { kind: 'dm', keys })).unreadable).toBe(1);
    expect((await openInventory(CAMPAIGN, { ...response, entries: [{ ...entry, characterId: ids[0] }] }, { kind: 'dm', keys })).unreadable).toBe(1);
    expect((await openInventory(CAMPAIGN, { ...response, authors: { [AUTHOR]: serializeSigningPublicKeys(generateSigningKeypair()) } }, { kind: 'dm', keys })).unreadable).toBe(1);
    dropAllShared();
    expect((await openInventory(CAMPAIGN, response, { kind: 'dm', keys })).entries[0].change).not.toBe(first.change);
  });

  it('tells entries still wrapped for an earlier DM key from damaged ones', async () => {
    const { stored, keys, author } = await setup();
    const entry = await stored('01a25000-0000-7000-8000-00000000000c', 'good');
    const response: InventoryResponse = { entries: [{ ...entry, dmKeyVersion: entry.dmKeyVersion - 1 }], authors: { [AUTHOR]: author }, owners: {}, members: {} };
    const before = await openInventory(CAMPAIGN, response, { kind: 'dm', keys });
    expect([before.entries.length, before.unreadableHolders, before.damagedHolders]).toEqual([0, [CHARACTER], []]);
    const after = await openInventory(CAMPAIGN, { ...response, entries: [entry] }, { kind: 'dm', keys });
    expect([after.entries.length, after.unreadableHolders]).toEqual([1, []]);
  });

  it('tries an entry again after it did not open', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ success: true, flagged: 1 }), { status: 200 })));
    const { stored, keys, author } = await setup();
    const entry = await stored('01a25000-0000-7000-8000-00000000000b', 'good');
    const response: InventoryResponse = { entries: [{ ...entry, dmWrappedKey: 'AAAA' }], authors: { [AUTHOR]: author }, owners: {}, members: {} };
    expect((await openInventory(CAMPAIGN, response, { kind: 'dm', keys })).unreadable).toBe(1);
    expect((await openInventory(CAMPAIGN, { ...response, entries: [entry] }, { kind: 'dm', keys })).entries).toHaveLength(1);
  });

  it('tells broken wraps from other failures', () => {
    expect(isBrokenDmWrap(new InventoryError(422, 'dm-wrap-broken'))).toBe(true);
    expect(isBrokenDmWrap(new InventoryError(409, 'dm-key-version'))).toBe(false);
    expect(isBrokenDmWrap(new Error('decrypt-failed'))).toBe(false);
  });
});

describe('a chest nobody could open', () => {
  it('takes nothing while its party has no member with keys', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ success: true, ids: [ids[0]] }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const { keys } = await setup();
    const identity = { userId: AUTHOR, signingKeys: serializeSigningPrivateKeys(generateSigningKeypair()) } as never;
    const write = (members: { id: string; publicKeys: ReturnType<typeof serializePublicKeys> | null }[]) =>
      recordInventoryChanges(CAMPAIGN, keys, identity, { owners: {}, members: { [ids[1]]: members } }, [{ id: ids[0], partyId: ids[1], coins: {}, items: [{ name: 'Rope', quantity: 1 }], reason: '' }], null);
    expect(lockedChest(await write([]).catch((err: unknown) => err))).toBe('storageNoMembersError');
    expect(lockedChest(await write([{ id: AUTHOR, publicKeys: null }]).catch((err: unknown) => err))).toBe('storageNoKeysError');
    expect(lockedChest(new InventoryError(409, 'entry-too-large'))).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    await write([{ id: AUTHOR, publicKeys: serializePublicKeys(generateHybridKeypair()) }]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('entries with too much text', () => {
  it('are named before anything is sent, smaller ones go out', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ success: true, ids: [ids[0]] }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const { keys } = await setup();
    const identity = { userId: AUTHOR, signingKeys: serializeSigningPrivateKeys(generateSigningKeypair()) } as never;
    const recipients = { owners: { [CHARACTER]: { id: AUTHOR, publicKeys: serializePublicKeys(generateHybridKeypair()) } }, members: {} };
    const write = (count: number) =>
      recordInventoryChanges(
        CAMPAIGN,
        keys,
        identity,
        recipients,
        [{ id: ids[0], characterId: CHARACTER, coins: {}, items: Array.from({ length: count }, (_, i) => ({ name: `Brief ${i}`, quantity: 1, text: 'ü'.repeat(1000) })), reason: '' }],
        null,
      );
    const error = await write(40).catch((err: unknown) => err);
    expect(isTooLarge(error)).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
    // Padded to the largest size the server takes
    expect(await write(25)).toEqual([ids[0]]);
    expect(isTooLarge(new InventoryError(413, 'x'))).toBe(false);
  });
});
