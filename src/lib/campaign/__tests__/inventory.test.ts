import { describe, expect, it } from 'vitest';
import { applyInventoryChanges, changeAllowed, conditionMoveAllowed, giftsToBook, holdingsCover, itemKey, parseInventoryChange, piecesOf, textMark, toStoredChange, withKnownDetails, type CountedChange, type HeldItem, type InventoryChange, type TransferLine } from '../inventory';
import { awaitingCheck, countingChanges, entryValid, openTrades, type OpenedEntry } from '../inventoryStore';
import { defaultCurrencyBook } from '../currency';
import { defaultConditionSettings } from '../../items/conditions';

const CHARACTER = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const ID_A = '01a25000-0000-7000-8000-000000000001';
const ID_B = '01a25000-0000-7000-8000-000000000002';
const book = defaultCurrencyBook();

const change = (id: string, coins: InventoryChange['coins'], items: InventoryChange['items'], kind?: 'exchange'): InventoryChange => ({
  v: 2,
  id,
  characterId: CHARACTER,
  coins,
  items,
  reason: '',
  ...(kind ? { kind } : {}),
});

describe('parseInventoryChange', () => {
  it('accepts coins one by one, rules items and free text', () => {
    const parsed = parseInventoryChange(change(ID_A, { 'srd:gp': 5, 'srd:sp': -2 }, [{ ref: 'srd:item:rope', quantity: 1 }, { name: ' Silver key ', quantity: 1 }]));
    expect(parsed?.coins).toEqual({ 'srd:gp': 5, 'srd:sp': -2 });
    expect(parsed?.items).toEqual([{ ref: 'srd:item:rope', quantity: 1 }, { name: 'Silver key', quantity: 1 }]);
  });

  it('reads version 1 entries as a copper value', () => {
    const parsed = parseInventoryChange({ v: 1, id: ID_A, characterId: CHARACTER, coins: 2500, items: [], reason: '' });
    expect(parsed).toMatchObject({ v: 2, coins: {}, legacyCopper: 2500 });
    expect(parsed && toStoredChange(parsed)).not.toHaveProperty('legacyCopper');
  });

  it('rejects empty changes, zero counts, unknown fields and exchanges with items', () => {
    expect(parseInventoryChange(change(ID_A, {}, []))).toBeNull();
    // Only known keys, in items and in version 1 entries too
    expect(parseInventoryChange(change(ID_A, {}, [{ ref: 'srd:item:rope', quantity: 1, price: 3 } as never]))).toBeNull();
    expect(parseInventoryChange({ v: 1, id: ID_A, characterId: CHARACTER, coins: 5, items: [], reason: '', note: 'x' })).toBeNull();
    expect(parseInventoryChange(change(ID_A, { 'srd:gp': 0 }, []))).toBeNull();
    expect(parseInventoryChange({ ...change(ID_A, { 'srd:gp': 1 }, []), extra: 1 })).toBeNull();
    expect(parseInventoryChange(change(ID_A, { 'srd:gp': 1 }, [{ name: 'x', quantity: 1 }], 'exchange'))).toBeNull();
  });
});

describe('gift entries (phase M6)', () => {
  const gift = { key: 'feat.test-purse.gift.purse', level: 3 };
  const booked = (coins: InventoryChange['coins'], extra: Record<string, unknown> = {}) => ({ ...change(ID_A, coins, []), kind: 'gift', gift, ...extra });

  it('accepts a gift with its key and level, and lets owners book only gains', () => {
    const parsed = parseInventoryChange(booked({ 'srd:gp': 10 }));
    expect(parsed?.gift).toEqual(gift);
    expect(parsed && changeAllowed(parsed, 'owner', book)).toBe(true);
    const taking = parseInventoryChange(booked({ 'srd:gp': -10 }));
    expect(taking && changeAllowed(taking, 'owner', book)).toBe(false);
  });

  it('books owed gifts with coins or items once; a declined one again only when the build owes something else', () => {
    const owed = { ...gift, coins: { 'srd:gp': 10 }, items: [] };
    const xpOnly = { ...gift, level: 4, coins: {}, items: [] };
    expect(giftsToBook([owed, xpOnly], [])).toEqual([owed]);
    expect(giftsToBook([owed], [{ ...gift, line: { coins: { 'srd:gp': 10 }, items: [] }, declined: false }])).toEqual([]);
    expect(giftsToBook([owed], [{ ...gift, line: { coins: { 'srd:gp': 10 }, items: [] }, declined: true }])).toEqual([]);
    expect(giftsToBook([owed], [{ ...gift, line: { coins: { 'srd:gp': 50 }, items: [] }, declined: true }])).toEqual([owed]);
  });

  it('rejects gifts without a reference, with unknown keys, levels out of range or on other kinds', () => {
    expect(parseInventoryChange(booked({ 'srd:gp': 10 }, { gift: undefined }))).toBeNull();
    expect(parseInventoryChange(booked({ 'srd:gp': 10 }, { gift: { ...gift, extra: 1 } }))).toBeNull();
    expect(parseInventoryChange(booked({ 'srd:gp': 10 }, { gift: { ...gift, level: 21 } }))).toBeNull();
    expect(parseInventoryChange(booked({ 'srd:gp': 10 }, { gift: { ...gift, key: 'bad key' } }))).toBeNull();
    expect(parseInventoryChange(booked({ 'srd:gp': 10 }, { kind: 'use' }))).toBeNull();
  });
});

describe('text items of players (plan 06)', () => {
  const none = { items: [], coins: 0 };
  const text = (id: string, items: unknown[], extra: Record<string, unknown> = {}) => ({ ...change(id, {}, []), items, kind: 'text', ...extra });
  const strict = (value: unknown) => ({ ...parseInventoryChange(value)!, strict: true as const });
  const names = (count: number, from = 0) => Array.from({ length: count }, (_, index) => ({ name: `Item ${from + index}`, quantity: 1 }));

  it('lets the owner write down and rename names, and nobody else', () => {
    const parsed = parseInventoryChange(text(ID_A, [{ name: 'Rusty key', quantity: -1 }, { name: 'Mill key', quantity: 1 }]));
    expect(parsed && changeAllowed(parsed, 'owner', book)).toBe(true);
    expect(parsed && changeAllowed(parsed, 'leader', book)).toBe(false);
  });

  it('rejects rules items, coins, stages, storages, transfers and empty lists', () => {
    expect(parseInventoryChange(text(ID_A, [{ ref: 'srd:item:dagger', quantity: 1 }]))).toBeNull();
    expect(parseInventoryChange(text(ID_A, [{ name: 'Key', quantity: 1 }], { coins: { 'srd:gp': 1 } }))).toBeNull();
    expect(parseInventoryChange(text(ID_A, [{ name: 'Key', quantity: 1, condition: 'worn' }]))).toBeNull();
    expect(parseInventoryChange(text(ID_A, [{ name: 'Key', quantity: 1 }], { characterId: undefined, partyId: CHARACTER }))).toBeNull();
    expect(parseInventoryChange(text(ID_A, [{ name: 'Key', quantity: 1 }], { transfer: { [CHARACTER]: { coins: {}, items: [{ name: 'Key', quantity: 1 }] } } }))).toBeNull();
    expect(parseInventoryChange(text(ID_A, []))).toBeNull();
  });

  it('skips an entry that takes a text item the character does not hold', () => {
    expect(applyInventoryChanges(none, [strict(text(ID_A, [{ name: 'Key', quantity: -1 }, { name: 'Crown', quantity: 1 }]))], book).items).toEqual([]);
  });

  it('stops at 100 different text items, but still recounts, renames and takes away', () => {
    const id = (index: number) => `01a25000-0000-7000-8000-0000000001${String(index).padStart(2, '0')}`;
    const full = [strict(text(id(0), names(50))), strict(text(id(1), names(50, 50)))];
    const count = (...more: unknown[]) => applyInventoryChanges(none, [...full, ...more.map(strict)], book).items.length;
    expect(count()).toBe(100);
    expect(count(text(id(2), [{ name: 'One more', quantity: 1 }]))).toBe(100);
    expect(applyInventoryChanges(none, [...full, strict(text(id(2), [{ name: 'ITEM 3', quantity: 4 }]))], book).items.find((item) => 'name' in item && item.name === 'Item 3')?.quantity).toBe(5);
    expect(count(text(id(2), [{ name: 'Item 3', quantity: -1 }, { name: 'One more', quantity: 1 }]))).toBe(100);
    expect(count(text(id(2), [{ name: 'Item 3', quantity: -1 }]))).toBe(99);
  });

  describe('description and picture', () => {
    const image = { path: `${CHARACTER}/${ID_A}.bin`, key: `${'A'.repeat(43)}=`, width: 640, height: 480 };
    const key = { name: 'Key', quantity: 1, text: 'Rusty.', image };
    const held = (...changes: unknown[]) => applyInventoryChanges(none, changes.map(strict), book).items;

    it('reads them on text items that come, and nowhere else', () => {
      expect(parseInventoryChange(text(ID_A, [key]))?.items).toEqual([key]);
      expect(parseInventoryChange(text(ID_A, [{ ...key, quantity: -1 }]))).toBeNull();
      expect(parseInventoryChange({ ...change(ID_A, {}, []), items: [{ ref: 'srd:item:dagger', quantity: 1, text: '+3 to attack' }] })).toBeNull();
      expect(parseInventoryChange(text(ID_A, [{ ...key, text: ' ' }]))).toBeNull();
      expect(parseInventoryChange(text(ID_A, [{ ...key, text: 'a'.repeat(1001) }]))).toBeNull();
      expect(parseInventoryChange(text(ID_A, [{ ...key, image: { ...image, path: 'https://example.test/a.png' } }]))).toBeNull();
      expect(parseInventoryChange(text(ID_A, [{ ...key, image: { ...image, alt: 'A key' } }]))).toBeNull();
    });

    const mark = textMark(key);

    it('keeps items of one name with other details apart, so no text is lost', () => {
      const shiny = { name: 'Key', quantity: 1, text: 'Shiny.' };
      expect(held(text(ID_A, [key]), text(ID_B, [{ ...key, name: 'KEY', quantity: 2 }]))).toEqual([{ ...key, quantity: 3 }]);
      expect(held(text(ID_A, [key]), text(ID_B, [shiny, { name: 'Key', quantity: 4 }]))).toEqual([key, shiny, { name: 'Key', quantity: 4 }]);
      // The owner changes one of them
      expect(held(text(ID_A, [key, shiny]), text(ID_B, [{ name: 'Key', quantity: -1, mark }, { name: 'Key', quantity: 1 }]))).toEqual([shiny, { name: 'Key', quantity: 1 }]);
    });

    it('takes from a member only the line the mark names', () => {
      expect(held(text(ID_A, [key]), text(ID_B, [{ name: 'Key', quantity: -1 }]))).toEqual([key]);
      expect(held(text(ID_A, [key]), text(ID_B, [{ name: 'Key', quantity: -1, mark: 'f'.repeat(14) }]))).toEqual([key]);
      expect(held(text(ID_A, [key]), text(ID_B, [{ name: 'Key', quantity: -1, mark }]))).toEqual([]);
    });

    it('lets a DM take by the name alone, plain ones first', () => {
      const dm = (quantity: number) => change(ID_B, {}, [{ name: 'key', quantity }]);
      const all = [strict(text(ID_A, [{ ...key, quantity: 2 }, { name: 'Key', quantity: 1 }]))];
      expect(applyInventoryChanges(none, [...all, dm(-1)], book).items).toEqual([{ ...key, quantity: 2 }]);
      expect(applyInventoryChanges(none, [...all, dm(-2)], book).items).toEqual([key]);
      expect(applyInventoryChanges(none, [...all, dm(-9)], book).items).toEqual([]);
    });

    it('reads a mark only where the details are written elsewhere', () => {
      expect(parseInventoryChange(text(ID_A, [{ name: 'Key', quantity: 1, mark }]))).toBeNull();
      expect(parseInventoryChange(text(ID_A, [{ ...key, mark }]))).toBeNull();
      expect(parseInventoryChange(text(ID_A, [{ name: 'Key', quantity: -1, mark: 'x' }]))).toBeNull();
      expect(parseInventoryChange({ ...change(ID_A, {}, []), items: [{ ref: 'srd:item:dagger', quantity: -1, mark }] })).toBeNull();
    });

    it('balances a trade only when the receiver gets the item that was given', () => {
      const other = '01a24f67-bae7-77a8-bb61-c224b3b185b9';
      const trade = (got: InventoryChange['items'][number]) =>
        parseInventoryChange(
          toStoredChange({
            v: 2, id: ID_A, characterId: CHARACTER, coins: {}, reason: '', kind: 'trade', items: [got],
            transfer: { [CHARACTER]: { coins: {}, items: [key] }, [other]: { coins: {}, items: [{ ...key, quantity: -1 }] } },
          }),
        )!;
      expect(changeAllowed(trade(key), 'owner', book)).toBe(true);
      expect(changeAllowed(trade({ ...key, text: 'Forged.' }), 'owner', book)).toBe(false);
    });

    it('counts a second click on the same form once', () => {
      expect(held(text(ID_A, [key]), text(ID_A, [key]))).toEqual([key]);
    });

    it('stores them once: on what comes and in offers, not on what goes or in the other side\'s list', () => {
      const line = { coins: {}, items: [key] };
      const stored = toStoredChange({ v: 2, id: ID_A, characterId: CHARACTER, coins: {}, reason: '', items: [{ ...key, quantity: -1 }, key], kind: 'trade', transfer: { [CHARACTER]: line }, offers: { [CHARACTER]: line } });
      expect(stored.items).toEqual([{ name: 'Key', quantity: -1, mark }, key]);
      expect(stored.transfer?.[CHARACTER].items).toEqual([{ name: 'Key', quantity: 1, mark }]);
      expect(stored.offers?.[CHARACTER].items).toEqual([key]);
    });
  });
});

describe('applyInventoryChanges', () => {
  const base = { items: [{ item: 'srd:item:rope', quantity: 1 }], coins: 1550 };

  it('starts with the sheet coins as gold, silver and copper', () => {
    expect(applyInventoryChanges(base, [], book).coins).toEqual({ 'srd:gp': 15, 'srd:sp': 5 });
  });

  it('adds and takes coins and items, never below zero, and drops empty lines', () => {
    const result = applyInventoryChanges(
      base,
      [change(ID_A, { 'srd:gp': -20, 'srd:sp': 3 }, [{ ref: 'srd:item:rope', quantity: -2 }, { name: 'Silver key', quantity: 2 }]), change(ID_B, {}, [{ name: 'silver KEY', quantity: -1 }])],
      book,
    );
    expect(result.coins).toEqual({ 'srd:sp': 8 });
    expect(result.items).toEqual([{ name: 'Silver key', quantity: 1 }]);
  });

  it('counts a replayed change once and version 1 entries as coins', () => {
    const once = change(ID_A, { 'srd:gp': 2 }, []);
    expect(applyInventoryChanges(base, [once, once], book).coins['srd:gp']).toBe(17);
    const legacy = parseInventoryChange({ v: 1, id: ID_B, characterId: CHARACTER, coins: -1000, items: [], reason: '' });
    expect(applyInventoryChanges(base, legacy ? [legacy] : [], book).coins).toEqual({ 'srd:gp': 5, 'srd:sp': 5 });
  });
});

describe('changeAllowed', () => {
  it('lets owners only swap coins of one currency at equal value', () => {
    expect(changeAllowed(change(ID_A, { 'srd:gp': 50 }, []), 'dm', book)).toBe(true);
    expect(changeAllowed(change(ID_A, { 'srd:gp': 50 }, []), 'owner', book)).toBe(false);
    expect(changeAllowed(change(ID_A, { 'srd:sp': -10, 'srd:gp': 1 }, [], 'exchange'), 'owner', book)).toBe(true);
    expect(changeAllowed(change(ID_A, { 'srd:sp': -9, 'srd:gp': 1 }, [], 'exchange'), 'owner', book)).toBe(false);
  });
});

describe('party transfers', () => {
  const PARTY = '01a2425b-785b-7f9e-8066-0e75393dc0ea';
  const OTHER = '01a240ba-49b1-7b35-aa51-8d1cce39a2ff';
  const storage = (coins: InventoryChange['coins'], kind: 'deposit' | 'withdrawal' | 'leader', transfer: NonNullable<InventoryChange['transfer']>): InventoryChange => ({
    v: 2,
    id: ID_A,
    partyId: PARTY,
    coins,
    items: [],
    reason: '',
    kind,
    transfer,
  });

  it('parses storage sides and rejects transfer lists on characters', () => {
    const side = storage({ 'srd:gp': 5 }, 'deposit', { [CHARACTER]: { coins: { 'srd:gp': -5 }, items: [] } });
    expect(parseInventoryChange(side)).toEqual(side);
    expect(parseInventoryChange({ ...change(ID_A, { 'srd:gp': 1 }, []), kind: 'leader', transfer: { [CHARACTER]: { coins: {}, items: [] } } })).toBeNull();
    expect(parseInventoryChange({ ...side, characterId: CHARACTER })).toBeNull();
  });

  it('lets members deposit and receive approved withdrawals, with matching signs', () => {
    expect(changeAllowed({ ...change(ID_A, { 'srd:gp': -5 }, []), kind: 'deposit' }, 'owner', book)).toBe(true);
    expect(changeAllowed({ ...change(ID_A, { 'srd:gp': 5 }, []), kind: 'deposit' }, 'owner', book)).toBe(false);
    expect(changeAllowed(storage({ 'srd:gp': 5 }, 'deposit', { [CHARACTER]: { coins: { 'srd:gp': -5 }, items: [] } }), 'owner', book)).toBe(true);
    // The storage gains more than the character gives
    expect(changeAllowed(storage({ 'srd:gp': 50 }, 'deposit', { [CHARACTER]: { coins: { 'srd:gp': -5 }, items: [] } }), 'owner', book)).toBe(false);
    expect(changeAllowed(storage({ 'srd:gp': -5 }, 'withdrawal', { [CHARACTER]: { coins: { 'srd:gp': 5 }, items: [] } }), 'owner', book)).toBe(true);
  });

  it('shows a request for one of two text items of the same name with its own description', () => {
    const held: HeldItem[] = [
      { name: 'Old letter', quantity: 1, text: 'From the miller' },
      { name: 'Old letter', quantity: 1, text: 'From the duke' },
    ];
    const wanted = piecesOf(held[1], 1);
    const stored = toStoredChange({ ...change(ID_A, {}, [{ ...wanted, quantity: -1 }]), kind: 'withdrawal', transfer: { [CHARACTER]: { coins: {}, items: [wanted] } } });
    const [bare] = stored.transfer![CHARACTER].items;
    expect(bare).not.toHaveProperty('text');
    expect(withKnownDetails([bare], held)).toEqual([{ name: 'Old letter', quantity: 1, text: 'From the duke' }]);
    // Nobody holds it any more: the mark stays, so the view can say that the text is missing
    expect(withKnownDetails([bare], [held[0]])).toEqual([bare]);
    expect(withKnownDetails([{ name: 'Old letter', quantity: 1 }], held)).toEqual([{ name: 'Old letter', quantity: 1 }]);
  });

  it('takes the very line that is held: with its condition or its details', () => {
    const held: HeldItem[] = [
      { ref: 'srd:rope', quantity: 3, condition: 'worn' },
      { name: 'Silver key', quantity: 2, text: 'An owl on the bow', condition: 'good' },
    ];
    for (const item of held) expect(itemKey(piecesOf(item, 1))).toBe(itemKey(item));
    const took: CountedChange = { ...storage({}, 'withdrawal', {}), items: held.map((item) => ({ ...piecesOf(item, 1), quantity: -1 })), strict: true };
    const start: CountedChange = { ...change(ID_B, {}, []), items: held };
    expect(applyInventoryChanges({ items: [], coins: 0 }, [start, took], book, 'good').items.map(({ quantity }) => quantity)).toEqual([2, 1]);
    // A second request for the last piece finds nothing left
    const last = applyInventoryChanges({ items: [], coins: 0 }, [start, took], book, 'good');
    expect(holdingsCover(last, { ...took, items: [{ ...piecesOf(held[1], 1), quantity: -1 }] }, 'good')).toBe(true);
    expect(holdingsCover(last, { ...took, items: [{ ...piecesOf(held[1], 2), quantity: -2 }] }, 'good')).toBe(false);
  });

  it('lets the leader hand out but never take', () => {
    const out = storage({ 'srd:gp': -7 }, 'leader', {
      [CHARACTER]: { coins: { 'srd:gp': 3 }, items: [] },
      [OTHER]: { coins: { 'srd:gp': 4 }, items: [] },
    });
    expect(changeAllowed(out, 'leader', book)).toBe(true);
    expect(changeAllowed(out, 'owner', book)).toBe(false);
    expect(changeAllowed({ ...change(ID_A, { 'srd:gp': -3 }, []), kind: 'leader' }, 'leader', book)).toBe(false);
    const taking = storage({ 'srd:gp': -1 }, 'leader', {
      [CHARACTER]: { coins: { 'srd:gp': 3 }, items: [] },
      [OTHER]: { coins: { 'srd:gp': -2 }, items: [] },
    });
    expect(changeAllowed(taking, 'leader', book)).toBe(false);
  });
});

describe('trades between characters', () => {
  const OTHER = '01a240ba-49b1-7b35-aa51-8d1cce39a2ff';
  const ROPE = { ref: 'srd:rope', quantity: 1 };
  const side = (characterId: string, transfer: NonNullable<InventoryChange['transfer']>, id = ID_A): InventoryChange => ({
    v: 2,
    id,
    characterId,
    ...transfer[characterId],
    reason: '',
    kind: 'trade',
    transfer,
  });
  // CHARACTER gives a rope and gets 5 gp
  const deal = {
    [CHARACTER]: { coins: { 'srd:gp': 5 }, items: [{ ...ROPE, quantity: -1 }] },
    [OTHER]: { coins: { 'srd:gp': -5 }, items: [ROPE] },
  };

  it('parses both sides and rejects trades without the other character', () => {
    expect(parseInventoryChange(side(CHARACTER, deal))).toEqual(side(CHARACTER, deal));
    expect(parseInventoryChange(side(CHARACTER, { [CHARACTER]: deal[CHARACTER] }))).toBeNull();
    expect(parseInventoryChange({ ...side(CHARACTER, deal), transfer: undefined })).toBeNull();
  });

  it('counts balanced trades whose own change is its line', () => {
    expect(changeAllowed(side(CHARACTER, deal), 'owner', book)).toBe(true);
    expect(changeAllowed(side(OTHER, deal), 'owner', book)).toBe(true);
    expect(changeAllowed(side(CHARACTER, deal), 'leader', book)).toBe(false);
    // A side that takes more than the other gives
    const greedy = { ...deal, [CHARACTER]: { coins: { 'srd:gp': 50 }, items: deal[CHARACTER].items } };
    expect(changeAllowed(side(CHARACTER, greedy), 'owner', book)).toBe(false);
    // The entry's change differs from its line
    expect(changeAllowed({ ...side(CHARACTER, deal), coins: { 'srd:gp': 50 } }, 'owner', book)).toBe(false);
    // A gift: one side only gives
    const gift = { [CHARACTER]: { coins: { 'srd:gp': -3 }, items: [] }, [OTHER]: { coins: { 'srd:gp': 3 }, items: [] } };
    expect(changeAllowed(side(OTHER, gift), 'owner', book)).toBe(true);
  });
});

describe('both sides of a trade', () => {
  const OTHER = '01a240ba-49b1-7b35-aa51-8d1cce39a2ff';
  const DIST = '01a25000-0000-7000-8000-0000000000d1';
  const deal = {
    [CHARACTER]: { coins: { 'srd:gp': -3 }, items: [] },
    [OTHER]: { coins: { 'srd:gp': 3 }, items: [] },
  };
  const opened = (characterId: string, transfer: Record<string, TransferLine>, authorId = 'author', status: 'pending' | 'applied' = 'pending', id = characterId): OpenedEntry => ({
    entry: { id, characterId, partyId: null, authorId, authorRole: 'owner', status, distributionId: DIST } as OpenedEntry['entry'],
    change: { v: 2, id: ID_A, characterId, ...transfer[characterId], reason: '', kind: 'trade', transfer },
  });

  it('sets aside what was handed over until a DM browser checked it, and only what left', () => {
    const rope = { name: 'Rope', quantity: 1 };
    const swap = { [CHARACTER]: { coins: { 'srd:gp': -3, 'srd:sp': 2 }, items: [rope] }, [OTHER]: { coins: { 'srd:gp': 3, 'srd:sp': -2 }, items: [{ ...rope, quantity: -1 }] } };
    const at = (checkState: OpenedEntry['entry']['checkState'], characterId: string) => {
      const one = opened(characterId, swap, 'author', 'applied');
      return { ...one, entry: { ...one.entry, checkState } };
    };
    expect(awaitingCheck([at('waiting', CHARACTER), at('waiting', OTHER)], CHARACTER, book)).toMatchObject([{ coins: { 'srd:gp': -3 }, items: [] }]);
    expect(awaitingCheck([at('confirmed', CHARACTER)], CHARACTER, book)).toEqual([]);
    expect(awaitingCheck([at('declined', CHARACTER)], CHARACTER, book)).toEqual([]);
    expect(awaitingCheck([opened(CHARACTER, swap)], CHARACTER, book)).toEqual([]);
  });

  it('lists open offers and rejects sides that disagree', () => {
    const mine = opened(CHARACTER, deal);
    const theirs = opened(OTHER, deal);
    expect(openTrades([mine, theirs], CHARACTER, book)).toEqual([mine]);
    expect(entryValid(theirs, [mine, theirs], book)).toBe(true);
    const forged = opened(OTHER, { ...deal, [OTHER]: { coins: { 'srd:gp': 3 }, items: [] }, [CHARACTER]: { coins: { 'srd:gp': -3 }, items: [] } }, 'someone-else');
    expect(entryValid(forged, [mine, forged], book)).toBe(false);
    const bigger = { [CHARACTER]: { coins: { 'srd:gp': -30 }, items: [] }, [OTHER]: { coins: { 'srd:gp': 30 }, items: [] } };
    expect(entryValid(opened(OTHER, bigger), [mine, opened(OTHER, bigger)], book)).toBe(false);
    expect(openTrades([opened(CHARACTER, deal, 'author', 'applied')], CHARACTER, book)).toEqual([]);
  });
});

describe('applyInventoryChanges with member changes (audit WP-05, F-A5-1)', () => {
  const ID_C = '01a25000-0000-7000-8000-000000000003';
  const strict = (value: InventoryChange) => ({ ...value, strict: true as const });
  const start = { items: [{ item: 'srd:item:rope', quantity: 1 }], coins: 0 };

  it('skips a forged exchange that pays with coins the holder lacks', () => {
    const forged = strict(change(ID_A, { 'srd:cp': -1000, 'srd:gp': 10 }, [], 'exchange'));
    expect(applyInventoryChanges(start, [forged], book).coins).toEqual({});
    // The same entry from a DM role still clamps (unchanged behavior)
    expect(applyInventoryChanges(start, [change(ID_A, { 'srd:cp': -1000, 'srd:gp': 10 }, [], 'exchange')], book).coins).toEqual({ 'srd:gp': 10 });
  });

  it('skips a condition move of an item the holder does not have', () => {
    const forged = strict({ ...change(ID_A, {}, [{ ref: 'srd:item:plate-armor', condition: 'worn', quantity: -1 }, { ref: 'srd:item:plate-armor', condition: 'good', quantity: 1 }]), kind: 'condition' });
    const result = applyInventoryChanges(start, [forged], book, 'good');
    expect(result.items).toEqual([{ ref: 'srd:item:rope', quantity: 1, condition: 'good' }]);
  });

  it('applies a change as a whole when the holder holds what it takes', () => {
    const paid = strict(change(ID_A, { 'srd:gp': 5 }, []));
    const spend = strict(change(ID_B, { 'srd:gp': -3 }, [{ ref: 'srd:item:rope', quantity: -1 }, { ref: 'srd:item:torch', quantity: 2 }]));
    const result = applyInventoryChanges(start, [paid, spend], book);
    expect(result.coins).toEqual({ 'srd:gp': 2 });
    expect(result.items).toEqual([{ ref: 'srd:item:torch', quantity: 2 }]);
  });

  it('skips a trade or gift side that gives away more than is held, and keeps later changes', () => {
    const gift = strict(change(ID_A, { 'srd:gp': -50 }, [{ ref: 'srd:item:rope', quantity: -1 }]));
    const later = strict(change(ID_C, {}, [{ ref: 'srd:item:rope', quantity: -1 }]));
    const result = applyInventoryChanges(start, [gift, later], book);
    expect(result.items).toEqual([]);
    expect(result.coins).toEqual({});
  });

  it('skips a member change that uses up more than the holder has', () => {
    const used = strict(change(ID_A, {}, [{ ref: 'srd:item:rope', quantity: -2 }]));
    expect(applyInventoryChanges(start, [used], book).items).toEqual([{ ref: 'srd:item:rope', quantity: 1 }]);
  });
});

describe('countingChanges', () => {
  it('marks member changes strict and leaves DM changes as they are', () => {
    const entry = (id: string, authorRole: 'owner' | 'dm'): OpenedEntry => ({
      entry: { id, characterId: CHARACTER, partyId: null, authorId: 'author', authorRole, status: 'applied', distributionId: null } as never,
      change: { ...change(id, {}, [{ ref: 'srd:item:rope', quantity: -1 }]), kind: 'use' },
    });
    const counted = countingChanges([entry(ID_A, 'owner'), entry(ID_B, 'dm')], CHARACTER, book, null);
    expect(counted.map((item) => item.strict)).toEqual([true, undefined]);
  });

  it('counts a condition request a DM role approved in full, and an own repair only when held', () => {
    const settings = { ...defaultConditionSettings(), mode: 'standard' as const, wear: 'manual' as const };
    const repair = (id: string, decidedBy: string | null): OpenedEntry => ({
      entry: { id, characterId: CHARACTER, partyId: null, authorId: 'author', authorRole: 'owner', status: 'applied', distributionId: null, decidedBy } as never,
      change: { ...change(id, {}, [{ ref: 'srd:item:dagger', condition: 'worn', quantity: -1 }, { ref: 'srd:item:dagger', condition: 'good', quantity: 1 }]), kind: 'condition' },
    });
    const counted = countingChanges([repair(ID_A, 'dm-user'), repair(ID_B, null)], CHARACTER, book, settings);
    expect(counted.map((item) => [item.id, item.strict])).toEqual([[ID_A, undefined]]);
  });

  it('counts a shop trade a DM browser booked in full, so it matches the shop', () => {
    const trade: OpenedEntry = {
      entry: { id: ID_A, characterId: CHARACTER, partyId: null, authorId: 'author', authorRole: 'owner', status: 'applied', distributionId: null, decidedBy: 'dm-user' } as never,
      change: { ...change(ID_A, { 'srd:gp': -1 }, [{ ref: 'srd:item:rope', quantity: 1 }]), kind: 'shop', shop: { id: ID_B, order: { buy: [], sell: [], haggle: {} } } },
    };
    expect(countingChanges([trade], CHARACTER, book, null).map((item) => item.strict)).toEqual([undefined]);
  });
});

describe('conditionMoveAllowed (audit WP-05, F-A9c-2)', () => {
  const settings = (wear: 'manual' | 'automatic') => ({ ...defaultConditionSettings(), mode: 'standard' as const, wear });
  const move = (from: string, to: string) => ({ ...change(ID_A, {}, [{ ref: 'srd:item:chain-mail', condition: from, quantity: -1 }, { ref: 'srd:item:chain-mail', condition: to, quantity: 1 }]), kind: 'condition' as const });
  const material = { ...change(ID_A, {}, [{ ref: 'campaign:iron@1', condition: 'good', quantity: -1 }]), kind: 'condition' as const };

  it('lets automatic wear move down and repairs move up to the default stage', () => {
    expect(conditionMoveAllowed(move('good', 'worn'), settings('automatic'), false)).toBe(true);
    expect(conditionMoveAllowed(move('broken', 'good'), settings('automatic'), false)).toBe(true);
  });

  it('refuses a forged repair past the default stage without a DM decision', () => {
    expect(conditionMoveAllowed(move('broken', 'excellent'), settings('automatic'), false)).toBe(false);
    expect(conditionMoveAllowed(move('broken', 'excellent'), settings('automatic'), true)).toBe(true);
  });

  it('needs a DM decision for repairs under manual wear, and conditions on', () => {
    expect(conditionMoveAllowed(move('worn', 'good'), settings('manual'), false)).toBe(false);
    expect(conditionMoveAllowed(move('worn', 'good'), settings('manual'), true)).toBe(true);
    expect(conditionMoveAllowed(move('worn', 'good'), defaultConditionSettings(), true)).toBe(false);
  });

  it('keeps wear booked before a switch to manual wear', () => {
    expect(conditionMoveAllowed(move('good', 'worn'), settings('manual'), false)).toBe(true);
    expect(conditionMoveAllowed(move('worn', 'badly-worn'), settings('manual'), false)).toBe(true);
  });

  it('always lets material be used up', () => {
    expect(conditionMoveAllowed(material, settings('manual'), false)).toBe(true);
    expect(conditionMoveAllowed(material, null, false)).toBe(true);
  });
});

describe('picking ammunition up again', () => {
  const base = { items: [{ item: 'srd:item:arrows', quantity: 20 }], coins: 0 };
  const id = (index: number) => `01a25000-0000-7000-8000-0000000002${String(index).padStart(2, '0')}`;
  const booked = (index: number, kind: string, quantity: number, extra: object = {}) => ({ ...parseInventoryChange({ ...change(id(index), {}, [{ ref: 'srd:item:arrows', quantity }]), kind, ...extra })!, strict: true as const });
  const shots = (count: number, from = 0) => Array.from({ length: count }, (_, index) => booked(from + index, 'use', -1));
  const left = (changes: CountedChange[], skipped?: Set<string>) => applyInventoryChanges(base, changes, book, null, skipped).items[0]?.quantity;

  it('gives back at most half of what was shot, rounded down', () => {
    expect(left([...shots(9), booked(50, 'recover', 4)])).toBe(15);
    expect(left([...shots(9), booked(50, 'recover', 5)])).toBe(15);
    const skipped = new Set<string>();
    expect(left([...shots(1), booked(50, 'recover', 1)], skipped)).toBe(19);
    expect([...skipped]).toEqual([id(50)]);
    expect(left([booked(50, 'recover', 1)])).toBe(20);
  });

  it('keeps what was found when a shot from before is taken back', () => {
    const found = booked(50, 'recover', 4);
    expect(left([...shots(8), found])).toBe(16);
    expect(left([...shots(7), found])).toBe(16);
  });

  it('counts no shot that was fired with nothing left', () => {
    const three = { ...base, items: [{ item: 'srd:item:arrows', quantity: 3 }] };
    const skipped = new Set<string>();
    expect(applyInventoryChanges(three, [...shots(4), booked(50, 'recover', 2)], book, null, skipped).items[0]?.quantity).toBe(1);
    expect([...skipped]).toEqual([id(3)]);
  });

  it('shares the half between stages of the same ammunition', () => {
    const both = booked(50, 'recover', 2, { items: [{ ref: 'srd:item:arrows', quantity: 2, condition: 'good' }, { ref: 'srd:item:arrows', quantity: 2, condition: 'worn' }] });
    expect(applyInventoryChanges(base, [...shots(6), both], book, 'good').items.map((item) => [item.condition, item.quantity])).toEqual([['good', 16], ['worn', 1]]);
  });

  it('counts every shot once', () => {
    expect(left([...shots(8), booked(50, 'recover', 2), booked(51, 'recover', 2)])).toBe(14);
    expect(left([...shots(8), booked(50, 'recover', 4), ...shots(4, 8), booked(51, 'recover', 2)])).toBe(14);
  });

  it('is only for the owner and only for rules items that come', () => {
    const parsed = booked(50, 'recover', 4);
    expect(changeAllowed(parsed, 'owner', book)).toBe(true);
    expect(changeAllowed(parsed, 'leader', book)).toBe(false);
    const raw = { ...change(id(50), {}, [{ ref: 'srd:item:arrows', quantity: 4 }]), kind: 'recover' };
    expect(parseInventoryChange({ ...raw, items: [{ ref: 'srd:item:arrows', quantity: -4 }] })).toBeNull();
    expect(parseInventoryChange({ ...raw, items: [{ name: 'Arrows', quantity: 4 }] })).toBeNull();
    expect(parseInventoryChange({ ...raw, coins: { 'srd:gp': 1 } })).toBeNull();
    expect(parseInventoryChange({ ...raw, characterId: undefined, partyId: CHARACTER })).toBeNull();
    expect(parseInventoryChange({ ...raw, transfer: { [CHARACTER]: { coins: {}, items: [] } } })).toBeNull();
  });
});
