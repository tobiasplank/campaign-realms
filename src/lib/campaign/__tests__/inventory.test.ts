import { describe, expect, it } from 'vitest';
import { applyInventoryChanges, changeAllowed, parseInventoryChange, toStoredChange, type InventoryChange } from '../inventory';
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
