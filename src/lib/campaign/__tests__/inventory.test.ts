import { describe, expect, it } from 'vitest';
import { applyInventoryChanges, changeAllowed, parseInventoryChange, toStoredChange, type InventoryChange } from '../inventory';
import { entryValid, openTrades, type OpenedEntry } from '../inventoryStore';
import { defaultCurrencyBook } from '../currency';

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
    expect(parseInventoryChange(change(ID_A, { 'srd:gp': 0 }, []))).toBeNull();
    expect(parseInventoryChange({ ...change(ID_A, { 'srd:gp': 1 }, []), extra: 1 })).toBeNull();
    expect(parseInventoryChange(change(ID_A, { 'srd:gp': 1 }, [{ name: 'x', quantity: 1 }], 'exchange'))).toBeNull();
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
  const opened = (characterId: string, transfer: typeof deal, authorId = 'author', status: 'pending' | 'applied' = 'pending', id = characterId): OpenedEntry => ({
    entry: { id, characterId, partyId: null, authorId, authorRole: 'owner', status, distributionId: DIST } as OpenedEntry['entry'],
    change: { v: 2, id: ID_A, characterId, ...transfer[characterId as keyof typeof transfer], reason: '', kind: 'trade', transfer },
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
