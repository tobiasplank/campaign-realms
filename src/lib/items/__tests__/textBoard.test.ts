import { describe, expect, it, vi } from 'vitest';
import { countingId, parseInventoryChange, toStoredChange, type InventoryChange } from '../../campaign/inventory';
import type { ChangeDraft, OpenedEntry } from '../../campaign/inventoryStore';
import { defaultCurrencyBook } from '../../campaign/currency';
import { replaceDraft, replacedNotices, REPLACED_NOTICE_MS, undoDraft, type TextItem } from '../../campaign/textReplace';
import { defaultConditionSettings, type ConditionSettings } from '../conditions';
import { blockedBy, earlierRefs, holderState, textBoard } from '../textBoard';
import { exchangeThenOpen, sortDrafts } from '../exchangeBooking';
import { textLineOf, withLeft, withPrepared } from '../textNoteLines';
import { EMPTY_TEXT_NOTES } from '../textNotes';

const BRAM = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const MIRA = '01a24f67-bae7-77a8-bb61-c224b3b185b9';
const PARTY = '01a24f67-bae7-77a8-bb61-c224b3b185c1';
const id = (nr: number) => `01a25000-0000-7000-8000-${String(nr).padStart(12, '0')}`;
const REAL = 'srd:item:dagger';
const key: TextItem = { name: 'Rusty key', quantity: 2, text: 'Found under a plank.' };

let clock = 0;
const entry = (draft: ChangeDraft, authorRole: 'dm' | 'owner' = 'dm'): OpenedEntry => {
  const change = parseInventoryChange(JSON.parse(JSON.stringify(toStoredChange({ v: 2, ...draft } as InventoryChange))));
  if (!change) throw new Error('rejected');
  clock += 1;
  return {
    entry: { id: draft.id, characterId: draft.characterId ?? null, partyId: draft.partyId ?? null, authorId: authorRole, authorRole, status: 'applied', distributionId: null, createdAt: `2026-12-24T10:00:${String(clock % 60).padStart(2, '0')}Z` } as never,
    change,
  };
};
const writes = (nr: number, characterId: string, item: TextItem) => entry({ id: id(nr), characterId, coins: {}, items: [item], reason: '', kind: 'text' }, 'owner');
const board = (entries: OpenedEntry[], notes = EMPTY_TEXT_NOTES) => textBoard({ entries, equipment: new Map(), book: defaultCurrencyBook(), conditions: null, notes });

describe('overview of the text items', () => {
  it('puts everyone who carries the same item into one row, and other texts of that name into another', () => {
    const stored = entry({ id: id(3), partyId: PARTY, coins: {}, items: [{ ...key, quantity: 1 }], reason: '' });
    const { open, held } = board([writes(1, BRAM, key), writes(2, MIRA, { name: 'Rusty key', quantity: 1 }), stored]);
    expect(open.map((row) => row.holdings.map(({ holder, item }) => [holder, item.quantity]))).toEqual([[[MIRA, 1]], [[BRAM, 2], [`party:${PARTY}`, 1]]]);
    expect(held).toHaveLength(3);
  });

  it('says what became of an item of the same name, until the exchange is taken back', () => {
    const exchange = replaceDraft(id(3), { characterId: BRAM }, key, REAL);
    const entries = [writes(1, BRAM, key), writes(2, MIRA, { name: 'rusty  KEY', quantity: 1 }), entry(exchange)];
    const now = board(entries);
    expect(now.open).toHaveLength(1);
    expect(now.open[0].became).toMatchObject({ holder: BRAM, to: REAL, quantity: 2, from: key, undoable: true });
    expect(earlierRefs(now, 'RUSTY key')).toEqual([REAL]);
    expect([...now.carried]).toEqual([REAL]);
    const undone = board([...entries, entry(undoDraft(now.exchanges[0].draft, now.exchanges[0].from))]);
    expect(undone.exchanges).toEqual([]);
    expect(undone.open.map((row) => row.became)).toEqual([null, null]);
    expect(undone.held.find(({ holder }) => holder === BRAM)?.item).toEqual(key);
  });

  it('still lists an exchange whose undo id a member took', () => {
    const exchange = replaceDraft(id(3), { characterId: BRAM }, key, REAL);
    const squat = entry({ id: undoDraft(exchange, key).id, characterId: BRAM, coins: {}, items: [{ name: 'Pebble', quantity: 1 }], reason: '', kind: 'text' }, 'owner');
    const entries = [writes(1, BRAM, key), entry(exchange), squat];
    expect(board(entries).exchanges).toMatchObject([{ id: id(3), undoable: true }]);
    expect(board([...entries, entry(undoDraft(exchange, key))]).exchanges).toEqual([]);
  });

  it('lists only the exchange that counted when two DM roles were at it', () => {
    const entries = [writes(1, BRAM, key), entry(replaceDraft(id(2), { characterId: BRAM }, key, REAL)), entry(replaceDraft(id(3), { characterId: BRAM }, key, 'srd:item:torch'))];
    expect(board(entries).exchanges.map((exchange) => exchange.to)).toEqual([REAL]);
    expect([...holderState({ entries, equipment: new Map(), book: defaultCurrencyBook(), conditions: null }, BRAM).skipped]).toEqual([`replace:${id(3)}`]);
  });

  it('offers no undo once what came is gone', () => {
    const used = entry({ id: id(3), characterId: BRAM, coins: {}, items: [{ ref: REAL, quantity: -1 }], reason: '' });
    expect(board([writes(1, BRAM, key), entry(replaceDraft(id(2), { characterId: BRAM }, key, REAL)), used]).exchanges).toMatchObject([{ undoable: false }]);
  });

  it('offers the undo in campaigns with item conditions too, and brings the details back', () => {
    const conditions: ConditionSettings = { ...defaultConditionSettings(), mode: 'standard' };
    const withStages = (entries: OpenedEntry[]) => textBoard({ entries, equipment: new Map(), book: defaultCurrencyBook(), conditions, notes: EMPTY_TEXT_NOTES });
    const before = [writes(1, BRAM, key)];
    const { item } = withStages(before).held[0];
    expect(item.condition).toBeTruthy();
    const after = [...before, entry(replaceDraft(id(2), { characterId: BRAM }, item, REAL))];
    const [exchange] = withStages(after).exchanges;
    expect(exchange).toMatchObject({ undoable: true, from: item });
    expect(withStages([...after, entry(undoDraft(exchange.draft, exchange.from))]).held).toEqual([{ holder: BRAM, item }]);
  });

  it('separates what was left, per holder, and keeps notes when the player edits the item', () => {
    const entries = [writes(1, BRAM, key), writes(2, MIRA, key)];
    const { history } = board(entries);
    const notes = withPrepared(withLeft(EMPTY_TEXT_NOTES, BRAM, textLineOf(key), true, history), textLineOf(key), REAL, history);
    const seen = board(entries, notes);
    expect(seen.left.map((row) => row.holdings.map(({ holder }) => holder))).toEqual([[BRAM]]);
    expect(seen.open).toMatchObject([{ holdings: [{ holder: MIRA }], prepared: REAL }]);
    const renamed = entry({ id: id(3), characterId: MIRA, coins: {}, items: [{ name: key.name, quantity: -2, mark: textLineOf(key).mark }, { name: 'Old key', quantity: 2 }], reason: '', kind: 'text' }, 'owner');
    expect(board([...entries, renamed], notes).open).toMatchObject([{ line: { name: 'old key' }, prepared: REAL }]);
  });
});

describe('notice on the holder’s sheet', () => {
  const change = entry(replaceDraft(id(2), { characterId: BRAM }, key, REAL)).change;
  const at = new Map([[change.id, '2026-12-24T10:00:00Z']]);
  const now = Date.parse('2026-12-24T12:00:00Z');
  it('names a recent exchange that counted', () => {
    expect(replacedNotices([change], new Set(), at, now)).toEqual([{ id: change.id, name: 'Rusty key', ref: REAL }]);
    expect(replacedNotices([change], new Set([countingId(change)]), at, now)).toEqual([]);
    expect(replacedNotices([change], new Set(), at, now + REPLACED_NOTICE_MS)).toEqual([]);
  });
  it('is silent after the exchange was taken back', () => {
    const back = entry(undoDraft(replaceDraft(id(2), { characterId: BRAM }, key, REAL), key)).change;
    expect(replacedNotices([change, back], new Set(), at, now)).toEqual([]);
    expect(replacedNotices([change, back], new Set([countingId(back)]), at, now)).toHaveLength(1);
  });
});

describe('booking an exchange', () => {
  const state = { equipment: new Map(), book: defaultCurrencyBook(), conditions: null };
  const exchange = replaceDraft(id(9), { characterId: BRAM }, key, REAL);
  it('writes the undo although a member took its id, whatever kind the member gave it', () => {
    const back = undoDraft(exchange, key);
    const squats: ChangeDraft[] = [{ id: back.id, characterId: BRAM, coins: {}, items: [{ name: 'Pebble', quantity: 1 }], reason: '', kind: 'text' }, back];
    for (const squat of squats) {
      const before = [writes(1, BRAM, key), entry(exchange), entry(squat, 'owner')];
      expect(sortDrafts(state, before, [back])).toEqual({ write: [back], missed: [] });
      expect(sortDrafts(state, [...before, entry(back)], [back])).toEqual({ write: [], missed: [] });
    }
  });
  const mark = textLineOf(key).mark;
  /** Bram offers one key to Mira */
  const offer = (status: 'pending' | 'applied', checkState: 'waiting' | 'confirmed' | null = null): OpenedEntry => {
    const gives = { coins: {}, items: [{ name: key.name, quantity: -1, mark }] };
    const opened = entry({ id: id(5), characterId: BRAM, ...gives, reason: '', kind: 'trade', transfer: { [BRAM]: gives, [MIRA]: { coins: {}, items: [{ name: key.name, quantity: 1, mark }] } } }, 'owner');
    return { ...opened, entry: { ...opened.entry, status, checkState, distributionId: id(6) } };
  };

  it('never touches what an open offer holds, and says so before', () => {
    for (const waiting of [offer('pending'), offer('applied', 'waiting')]) {
      const entries = [writes(1, BRAM, key), waiting];
      expect(sortDrafts(state, entries, [exchange])).toEqual({ write: [], missed: [{ draft: exchange, why: 'offered' }] });
      expect(board(entries).held).toEqual([{ holder: BRAM, item: key, offered: true, trades: waiting.entry.status === 'pending' ? [id(6)] : [] }]);
    }
    const withdrawn = offer('pending');
    const entries = [writes(1, BRAM, key), { ...withdrawn, entry: { ...withdrawn.entry, status: 'withdrawn' as const } }];
    expect(blockedBy({ ...state, entries }, exchange)).toBeNull();
    expect(board(entries).held[0].offered).toBeUndefined();
  });

  it('writes nothing when the item is gone, or when an earlier try counted already', () => {
    expect(sortDrafts(state, [], [exchange]).missed).toEqual([{ draft: exchange, why: 'gone' }]);
    const other = replaceDraft(id(8), { characterId: BRAM }, key, 'srd:item:torch');
    expect(sortDrafts(state, [writes(1, BRAM, key), entry(other)], [exchange]).missed).toEqual([{ draft: exchange, why: 'gone' }]);
    expect(sortDrafts(state, [writes(1, BRAM, key), entry(exchange)], [exchange])).toEqual({ write: [], missed: [] });
    expect(sortDrafts(state, [writes(1, BRAM, key)], [exchange])).toEqual({ write: [exchange], missed: [] });
  });

  it('opens a secret item only after something was exchanged', async () => {
    const steps: string[] = [];
    const open = vi.fn(async () => void steps.push('open'));
    const gone = async () => [{ draft: exchange, why: 'gone' as const }];
    expect(await exchangeThenOpen([exchange], gone, open)).toMatchObject({ missed: [{ why: 'gone' }], opened: true });
    await expect(exchangeThenOpen([exchange], () => Promise.reject(new Error('offline')), open)).rejects.toThrow('offline');
    expect(open).not.toHaveBeenCalled();
    await exchangeThenOpen([exchange], async () => (steps.push('book'), []), open);
    expect(steps).toEqual(['book', 'open']);
  });

  it('says honestly when the item was exchanged but not opened', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await exchangeThenOpen([exchange], async () => [], () => Promise.reject(new Error('offline')))).toEqual({ missed: [], opened: false });
    log.mockRestore();
  });
});
