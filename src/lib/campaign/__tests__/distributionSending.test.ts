/** A distribution whose answer got lost is stored once, however often it is sent */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateRawAesKey } from '../../crypto/aes';
import { deriveDmKeypair } from '../../crypto/campaignKeys';
import { generateHybridKeypair, serializePublicKeys } from '../../crypto/hybridKem';
import { generateSigningKeypair, serializeSigningPrivateKeys, serializeSigningPublicKeys } from '../../crypto/signing';
import { defaultCurrencyBook } from '../currency';
import { DISTRIBUTION, entryIdOf, isInLedger, sendingOf, sendOnce, sendPlan, settle, type Sending } from '../distributionSending';
import { holdingsOf, InventoryError, openInventory, recordInventoryChanges, recordPartyTransfer, type InventoryReader } from '../inventoryStore';
import type { InventoryAuthorRole, InventoryEntryWrite, InventoryResponse, StoredInventoryEntry } from '../inventoryWire';

const id = (value: number) => `00000000-0000-7000-8000-${String(value).padStart(12, '0')}`;
const [CAMPAIGN, CHARACTER, CHEST, ME] = [1, 2, 3, 4].map(id);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function counter() {
  let count = 100;
  return () => id(++count);
}

describe('the attempt a click sends', () => {
  it('keeps its ids for the same plan only', () => {
    const newId = counter();
    const first = sendingOf(null, 'a');
    const entry = entryIdOf(first, CHARACTER, newId);
    expect(sendingOf(first, 'a')).toBe(first);
    expect(entryIdOf(first, CHARACTER, newId)).toBe(entry);
    expect(sendingOf(first, 'b')).toEqual({ plan: 'b', entryIds: {}, state: 'open' });
  });

  it('is unclear after a lost answer until the ledger can be read, not after a refusal', async () => {
    const attempt = sendingOf(null, 'a');
    const look = vi.fn(async (): Promise<boolean> => false);
    await expect(sendOnce(attempt, () => Promise.reject(new InventoryError(409, 'no')), look)).rejects.toThrow('no');
    expect([attempt.state, look.mock.calls.length]).toEqual(['open', 0]);
    const lost = () => Promise.reject(new TypeError('Failed to fetch'));
    look.mockRejectedValueOnce(new Error('offline'));
    await expect(sendOnce(attempt, lost, look)).rejects.toThrow('Failed');
    expect(attempt.state).toBe('unclear');
    look.mockRejectedValueOnce(new Error('offline'));
    await expect(settle(attempt, look)).rejects.toThrow('offline');
    expect(attempt.state).toBe('unclear');
    await settle(attempt, look);
    expect(attempt.state).toBe('open');
    look.mockResolvedValueOnce(true);
    expect(await sendOnce(attempt, lost, look)).toBe(true);
    expect(attempt.state).toBe('stored');
  });

  it('is not stored when it could not go out, and never goes out again once it is', async () => {
    const attempt = sendingOf(null, 'a');
    const send = vi.fn(async (): Promise<boolean> => false);
    const look = async () => false;
    expect(await sendOnce(attempt, send, look)).toBe(false);
    expect(attempt.state).toBe('open');
    send.mockResolvedValue(true);
    expect(await sendOnce(attempt, send, look)).toBe(true);
    expect(await sendOnce(attempt, send, look)).toBe(true);
    expect(send).toHaveBeenCalledTimes(2);
  });
});

/** A server that stores everything; the first answer gets lost */
async function world(authorRole: InventoryAuthorRole) {
  const dmKey = generateRawAesKey();
  const signer = generateSigningKeypair();
  const hybrid = generateHybridKeypair();
  const keys = { campaignId: CAMPAIGN, keys: { dm: { key: dmKey, version: 1 } }, dmKeypair: await deriveDmKeypair(dmKey, CAMPAIGN, 1) } as never;
  const identity = { userId: ME, signingKeys: serializeSigningPrivateKeys(signer) } as never;
  const person = { id: ME, publicKeys: serializePublicKeys(hybrid) };
  const recipients = { owners: { [CHARACTER]: person }, members: { [CHEST]: [person] }, storageChanges: { [CHEST]: 0 } };
  const entries: StoredInventoryEntry[] = [];
  let answers = 0;
  const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { distributionId?: string; entries?: InventoryEntryWrite[]; transfer?: { entries: InventoryEntryWrite[]; seen?: number } };
    // As `require_storage_counts` does: a leader hands out only on top of what was read
    if (body.transfer?.seen !== undefined && body.transfer.seen !== entries.filter((entry) => entry.partyId).length) return new Response(JSON.stringify({ success: false, error: '' }), { status: 409 });
    const distributionId = body.distributionId ?? id(500 + entries.length);
    for (const entry of body.transfer?.entries ?? body.entries ?? []) {
      entries.push({
        id: id(600 + entries.length),
        characterId: 'characterId' in entry ? entry.characterId : null,
        partyId: 'partyId' in entry ? entry.partyId : null,
        authorId: ME,
        authorRole,
        status: 'applied',
        distributionId,
        dmKeyVersion: 1,
        readerKeyVersion: 1,
        dmWrappedKey: entry.dmWrappedKey,
        readerWrappedKey: null,
        sealed: { iv: entry.iv, ciphertext: entry.ciphertext, signature: entry.signature },
        createdAt: '2026-12-28T10:00:00Z',
        decidedBy: null,
        shopId: null,
        checkState: null,
      });
    }
    answers += 1;
    if (answers === 1) throw new TypeError('Failed to fetch');
    return new Response(JSON.stringify({ success: true, ids: [], distributionId }), { status: 200 });
  });
  vi.stubGlobal('fetch', fetchMock);
  const reader: InventoryReader = { kind: 'dm', keys };
  const read = async () => {
    const response: InventoryResponse = { entries: [...entries], authors: { [ME]: serializeSigningPublicKeys(signer) }, owners: {}, members: {} };
    return (await openInventory(CAMPAIGN, response, reader)).entries;
  };
  return { keys, identity, recipients, entries, read };
}

const ROPE = { name: 'Rope', quantity: 2 };

describe('coins and items whose answer got lost', () => {
  it('are found by the distribution, so a DM role stores them once', async () => {
    const { keys, identity, recipients, entries, read } = await world('dm');
    const newId = counter();
    const attempt = sendingOf(null, 'a');
    const send = () => recordInventoryChanges(CAMPAIGN, keys, identity, recipients, [{ id: entryIdOf(attempt, CHARACTER, newId), characterId: CHARACTER, coins: {}, items: [ROPE], reason: '' }], entryIdOf(attempt, DISTRIBUTION, newId)).then(() => true);
    const look = async () => isInLedger(attempt, entries.map((entry) => ({ entry })), ME);
    expect(await sendOnce(attempt, send, look)).toBe(true);
    expect(entries).toHaveLength(1);
    expect(isInLedger(attempt, entries.map((entry) => ({ entry })), CHARACTER)).toBe(false);
    // Arrived only after the page looked: the same ids count once
    await send();
    expect(entries).toHaveLength(2);
    expect(holdingsOf(await read(), CHARACTER, defaultCurrencyBook()).items).toEqual([ROPE]);
  });

  it('are found by the change, so a leader stores them once', async () => {
    const { keys, identity, recipients, entries, read } = await world('leader');
    const newId = counter();
    const attempt = sendingOf(null, 'a');
    const send = () => recordPartyTransfer(CAMPAIGN, keys, identity, recipients, CHEST, 'leader', [{ characterId: CHARACTER, coins: {}, items: [ROPE] }], '', (holder) => entryIdOf(attempt, holder, newId)).then(() => true);
    expect(await sendOnce(attempt, send, async () => isInLedger(attempt, await read(), ME))).toBe(true);
    expect(entries).toHaveLength(2);
    expect(isInLedger(attempt, entries.map((entry) => ({ entry })), ME)).toBe(false);
  });
});

describe('a deposit whose answer got lost', () => {
  const PLAN = { coins: {}, items: [ROPE] };
  type Plan = typeof PLAN;

  /** Deposits as the sheet does; `offline`: how often nobody can look */
  async function sheet(offline: number) {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { keys, identity, recipients, entries, read } = await world('owner');
    const newId = counter();
    const held: { current: Sending<Plan> | null } = { current: null };
    let failing = offline;
    const look = async (sending: Sending<Plan>) => {
      if (failing-- > 0) throw new Error('offline');
      return isInLedger(sending, await read(), ME);
    };
    const send = (sending: Sending<Plan>) =>
      recordPartyTransfer(CAMPAIGN, keys, identity, recipients, CHEST, 'deposit', [{ characterId: CHARACTER, coins: {}, items: sending.plan.items.map((item) => ({ ...item, quantity: -item.quantity })) }], '', (holder) => entryIdOf(sending, holder, newId));
    return { deposit: (plan: Plan) => sendPlan(held, plan, send, look), entries };
  }

  it('is done when the inventory shows it right away', async () => {
    const { deposit, entries } = await sheet(0);
    expect(await deposit(PLAN)).toBe(true);
    expect(entries).toHaveLength(2);
  });

  it('says so when it was refused', async () => {
    const held: { current: Sending<Plan> | null } = { current: null };
    await expect(sendPlan(held, PLAN, () => Promise.reject(new InventoryError(409, 'no')), async () => false)).rejects.toThrow('no');
  });

  it('is not sent again by the next click, but is by the one after', async () => {
    const { deposit, entries } = await sheet(1);
    expect(await deposit(PLAN)).toBeNull();
    expect(await deposit(PLAN)).toBe(true);
    expect(entries).toHaveLength(2);
    // Meant that way: the first is done
    expect(await deposit(PLAN)).toBe(true);
    expect(entries).toHaveLength(4);
  });

  it('holds back everything while nobody can look, and a changed one once it turns up', async () => {
    const { deposit, entries } = await sheet(2);
    const more = { coins: {}, items: [{ ...ROPE, quantity: 3 }] };
    expect(await deposit(PLAN)).toBeNull();
    expect(await deposit(more)).toBeNull();
    expect(await deposit(more)).toBe(false);
    expect(entries).toHaveLength(2);
    expect(await deposit(more)).toBe(true);
    expect(entries).toHaveLength(4);
  });
});
