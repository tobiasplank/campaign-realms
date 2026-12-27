/**
 * Transfers checked by a DM browser (audit WP-05c): a waiting transfer
 * counts for nobody, a confirmed one counts in full, and the DM browser
 * declines forged deposits, gifts and trades whose givers lack what they give.
 * Gifts of homebrew grants (phase M6) count once and only as the approved
 * build owes them.
 */
import { describe, expect, it } from 'vitest';
import type { Holdings, InventoryChange, TransferLine } from '../inventory';
import { countingChanges, type OpenedEntry } from '../inventoryStore';
import type { InventoryCheckState, StoredInventoryEntry } from '../inventoryWire';
import { defaultCurrencyBook } from '../currency';
import type { OwedGift } from '../../rules/srd521/gifts';
import { giversOf, judgeTransfer, waitingTransfers, type VerdictContext } from '../transferChecks';

const book = defaultCurrencyBook();
const ALICE = '01a25100-0000-7000-8000-00000000000a';
const BRAM = '01a25100-0000-7000-8000-00000000000b';
const PARTY = '01a25100-0000-7000-8000-0000000000f0';
const DISTRIBUTION = '01a25100-0000-7000-8000-0000000000d1';
const PLAYER = 'player-user';
const DM = 'dm-user';

let counter = 0;
function opened(holder: { characterId: string } | { partyId: string }, change: Omit<InventoryChange, 'v' | 'id' | 'reason' | 'characterId' | 'partyId'>, extra: Partial<StoredInventoryEntry> = {}): OpenedEntry {
  counter++;
  const id = `01a25100-0000-7000-8000-${String(counter).padStart(12, '0')}`;
  const entry: StoredInventoryEntry = {
    id,
    characterId: 'characterId' in holder ? holder.characterId : null,
    partyId: 'partyId' in holder ? holder.partyId : null,
    authorId: PLAYER,
    authorRole: 'owner',
    status: 'applied',
    distributionId: DISTRIBUTION,
    dmKeyVersion: 1,
    readerKeyVersion: 1,
    dmWrappedKey: '',
    readerWrappedKey: null,
    sealed: { iv: '', ciphertext: '', signature: '' },
    createdAt: `2026-12-14T10:00:${String(counter).padStart(2, '0')}Z`,
    decidedBy: null,
    shopId: null,
    checkState: 'waiting',
    ...extra,
  };
  return { entry, change: { v: 2, id, reason: '', ...change, ...holder } as InventoryChange };
}

/** A deposit of `gold` gold pieces from Alice into the party storage */
function deposit(gold: number, state: InventoryCheckState | null = 'waiting'): OpenedEntry[] {
  const line: TransferLine = { coins: { 'srd:gp': -gold }, items: [] };
  return [
    opened({ characterId: ALICE }, { kind: 'deposit', coins: line.coins, items: [] }, { checkState: state }),
    opened({ partyId: PARTY }, { kind: 'deposit', coins: { 'srd:gp': gold }, items: [], transfer: { [ALICE]: line } }, { checkState: state }),
  ];
}

/** Alice gives Bram a rope; Bram gives Alice `gold` gold pieces */
function trade(gold: number): OpenedEntry[] {
  const alice: TransferLine = { coins: { 'srd:gp': gold }, items: [{ ref: 'srd:item:rope', quantity: -1 }] };
  const bram: TransferLine = { coins: { 'srd:gp': -gold }, items: [{ ref: 'srd:item:rope', quantity: 1 }] };
  const transfer = { [ALICE]: alice, [BRAM]: bram };
  return [
    opened({ characterId: ALICE }, { kind: 'trade', ...alice, transfer }, { decidedBy: PLAYER }),
    opened({ characterId: BRAM }, { kind: 'trade', ...bram, transfer }, { decidedBy: PLAYER }),
  ];
}

const holdings = (gold: number, rope = 0): Holdings => ({ coins: gold ? { 'srd:gp': gold } : {}, items: rope ? [{ ref: 'srd:item:rope', quantity: rope }] : [] });

function context(all: OpenedEntry[], held: Record<string, Holdings | null>, gifts: Record<string, OwedGift[] | null> = {}, incomplete: string[] = []): VerdictContext {
  return { all, book, conditions: null, holdings: (id) => held[id] ?? null, complete: (id) => !incomplete.includes(id), isDm: (userId) => userId === DM, gifts: (id) => gifts[id] ?? null };
}

describe('counting waiting and checked transfers', () => {
  it('counts a waiting deposit for neither side', () => {
    const entries = deposit(5);
    expect(countingChanges(entries, ALICE, book, null)).toEqual([]);
    expect(countingChanges(entries, `party:${PARTY}`, book, null)).toEqual([]);
  });

  it('counts a confirmed deposit in full on both sides', () => {
    const entries = deposit(5, 'confirmed');
    expect(countingChanges(entries, ALICE, book, null).map((change) => change.strict)).toEqual([undefined]);
    expect(countingChanges(entries, `party:${PARTY}`, book, null).map((change) => change.coins)).toEqual([{ 'srd:gp': 5 }]);
  });

  it('keeps counting entries written before the check existed', () => {
    const entries = deposit(5, null);
    expect(countingChanges(entries, `party:${PARTY}`, book, null)).toHaveLength(1);
  });
});

describe('judgeTransfer', () => {
  it('confirms a deposit the giver holds', () => {
    const entries = deposit(5);
    const [transfer] = waitingTransfers(entries);
    expect(giversOf(transfer).map((giver) => giver.entry.characterId)).toEqual([ALICE]);
    expect(judgeTransfer(transfer, context(entries, { [ALICE]: holdings(10) }))).toBe('confirm');
  });

  it('declines a forged deposit of coins the giver does not hold', () => {
    const entries = deposit(50);
    const [transfer] = waitingTransfers(entries);
    expect(judgeTransfer(transfer, context(entries, { [ALICE]: holdings(10) }))).toBe('decline');
  });

  it('declines a deposit whose storage side lists more than the character side gives', () => {
    const [character] = deposit(1);
    const storage = opened({ partyId: PARTY }, { kind: 'deposit', coins: { 'srd:gp': 50 }, items: [], transfer: { [ALICE]: { coins: { 'srd:gp': -50 }, items: [] } } });
    const entries = [character, storage];
    const [transfer] = waitingTransfers(entries);
    expect(judgeTransfer(transfer, context(entries, { [ALICE]: holdings(100) }))).toBe('decline');
  });

  it('declines a deposit without its character side', () => {
    const [, storage] = deposit(5);
    const [transfer] = waitingTransfers([storage]);
    expect(judgeTransfer(transfer, context([storage], { [ALICE]: holdings(10) }))).toBe('decline');
  });

  it('checks both givers of a trade', () => {
    const entries = trade(3);
    const [transfer] = waitingTransfers(entries);
    expect(judgeTransfer(transfer, context(entries, { [ALICE]: holdings(0, 1), [BRAM]: holdings(3) }))).toBe('confirm');
    expect(judgeTransfer(transfer, context(entries, { [ALICE]: holdings(0, 1), [BRAM]: holdings(2) }))).toBe('decline');
    expect(judgeTransfer(transfer, context(entries, { [ALICE]: holdings(5), [BRAM]: holdings(3) }))).toBe('decline');
  });

  it('leaves a giver whose holdings cannot be derived for a DM role, unless a DM role wrote or accepted it', () => {
    const entries = trade(3);
    const [transfer] = waitingTransfers(entries);
    expect(judgeTransfer(transfer, context(entries, { [ALICE]: holdings(0, 1) }))).toBe('unchecked');
    const vouched = entries.map((item) => ({ ...item, entry: { ...item.entry, decidedBy: DM } }));
    const [checked] = waitingTransfers(vouched);
    expect(judgeTransfer(checked, context(vouched, { [ALICE]: holdings(0, 1) }))).toBe('confirm');
  });

  it('waits for a giver whose ledger cannot be read in full, unless the other giver surely lacks something', () => {
    const entries = trade(3);
    const [transfer] = waitingTransfers(entries);
    expect(judgeTransfer(transfer, context(entries, { [ALICE]: holdings(0, 1), [BRAM]: holdings(3) }, {}, [ALICE]))).toBe('unchecked');
    expect(judgeTransfer(transfer, context(entries, { [ALICE]: holdings(0), [BRAM]: holdings(3) }, {}, [ALICE]))).toBe('unchecked');
    expect(judgeTransfer(transfer, context(entries, { [ALICE]: holdings(0, 1), [BRAM]: holdings(2) }, {}, [ALICE]))).toBe('decline');
  });

  it('lists only applied transfers that wait', () => {
    const withdrawn = deposit(5).map((item) => ({ ...item, entry: { ...item.entry, status: 'withdrawn' as const } }));
    expect(waitingTransfers([...withdrawn, ...deposit(5, 'confirmed')])).toEqual([]);
  });
});

describe('gifts of homebrew grants', () => {
  const KEY = 'feat.test-purse.gift.purse';
  // An invented feat gift: 10 gold pieces and a rope at level 3
  const owed: OwedGift = { key: KEY, level: 3, name: { en: 'Purse' }, coins: { 'srd:gp': 10 }, items: [{ ref: 'srd:item:rope', quantity: 1 }], xp: 0 };
  const booking = (gold: number, distributionId: string, extra: Partial<StoredInventoryEntry> = {}, level = 3) =>
    opened({ characterId: ALICE }, { kind: 'gift', coins: { 'srd:gp': gold }, items: [{ ref: 'srd:item:rope', quantity: 1 }], gift: { key: KEY, level } }, { distributionId, ...extra });
  const D1 = '01a25100-0000-7000-8000-0000000000e1';
  const D2 = '01a25100-0000-7000-8000-0000000000e2';

  it('confirms a gift the approved build owes', () => {
    const entries = [booking(10, D1)];
    const [transfer] = waitingTransfers(entries);
    expect(giversOf(transfer)).toEqual([]);
    expect(judgeTransfer(transfer, context(entries, {}, { [ALICE]: [owed] }))).toBe('confirm');
  });

  it('declines a gift with more coins than owed, or for a level not owed', () => {
    const more = [booking(50, D1)];
    expect(judgeTransfer(waitingTransfers(more)[0], context(more, {}, { [ALICE]: [owed] }))).toBe('decline');
    const level = [booking(10, D1, {}, 4)];
    expect(judgeTransfer(waitingTransfers(level)[0], context(level, {}, { [ALICE]: [owed] }))).toBe('decline');
  });

  it('waits while the build is not approved', () => {
    const entries = [booking(10, D1)];
    expect(judgeTransfer(waitingTransfers(entries)[0], context(entries, {}, { [ALICE]: null }))).toBe('unchecked');
  });

  it('waits while an earlier booking may be among entries that cannot be read', () => {
    const entries = [booking(10, D1)];
    expect(judgeTransfer(waitingTransfers(entries)[0], context(entries, {}, { [ALICE]: [owed] }, [ALICE]))).toBe('unchecked');
  });

  it('declines a second booking of the same gift, also after the first was confirmed', () => {
    const first = booking(10, D1, { checkState: 'confirmed' });
    const second = booking(10, D2);
    const entries = [first, second];
    const [transfer] = waitingTransfers(entries);
    expect(transfer.distributionId).toBe(D2);
    expect(judgeTransfer(transfer, context(entries, {}, { [ALICE]: [owed] }))).toBe('decline');
    expect(countingChanges(entries, ALICE, book, null)).toHaveLength(1);
  });

  it('lets a new booking count when the earlier one was declined', () => {
    const entries = [booking(50, D1, { checkState: 'declined', status: 'declined' }), booking(10, D2)];
    expect(judgeTransfer(waitingTransfers(entries)[0], context(entries, {}, { [ALICE]: [owed] }))).toBe('confirm');
  });

  it('counts a waiting gift for nobody and a confirmed one in full', () => {
    expect(countingChanges([booking(10, D1)], ALICE, book, null)).toEqual([]);
    expect(countingChanges([booking(10, D1, { checkState: 'confirmed' })], ALICE, book, null).map((change) => change.coins)).toEqual([{ 'srd:gp': 10 }]);
  });
});
