import { describe, expect, it } from 'vitest';
import { applyInventoryChanges, goldToCopper, parseInventoryChange, splitCoins, type InventoryChange } from '../inventory';

const CHARACTER = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const change = (id: string, coins: number, items: InventoryChange['items']): InventoryChange => ({
  v: 1,
  id,
  characterId: CHARACTER,
  coins,
  items,
  reason: '',
});
const ID_A = '01a25000-0000-7000-8000-000000000001';
const ID_B = '01a25000-0000-7000-8000-000000000002';

describe('parseInventoryChange', () => {
  it('accepts rules items and free text', () => {
    const parsed = parseInventoryChange(change(ID_A, 500, [{ ref: 'srd:item:rope', quantity: 1 }, { name: ' Silver key ', quantity: 1 }]));
    expect(parsed?.items).toEqual([{ ref: 'srd:item:rope', quantity: 1 }, { name: 'Silver key', quantity: 1 }]);
  });

  it('rejects empty changes, zero quantities and items with ref and name', () => {
    expect(parseInventoryChange(change(ID_A, 0, []))).toBeNull();
    expect(parseInventoryChange(change(ID_A, 0, [{ ref: 'srd:item:rope', quantity: 0 }]))).toBeNull();
    expect(parseInventoryChange({ ...change(ID_A, 0, []), items: [{ ref: 'srd:item:rope', name: 'x', quantity: 1 }] })).toBeNull();
    expect(parseInventoryChange({ ...change(ID_A, 1, []), extra: 1, v: 2 })).toBeNull();
  });
});

describe('applyInventoryChanges', () => {
  const base = { items: [{ item: 'srd:item:rope', quantity: 1 }], coins: 1000 };

  it('adds and takes, never below zero, and drops empty lines', () => {
    const result = applyInventoryChanges(base, [
      change(ID_A, -1500, [{ ref: 'srd:item:rope', quantity: -2 }, { name: 'Silver key', quantity: 2 }]),
      change(ID_B, 300, [{ name: 'silver KEY', quantity: -1 }]),
    ]);
    expect(result.coins).toBe(300);
    expect(result.items).toEqual([{ name: 'Silver key', quantity: 1 }]);
  });

  it('counts a replayed change once', () => {
    const once = change(ID_A, 200, []);
    expect(applyInventoryChanges(base, [once, once]).coins).toBe(1200);
  });
});

describe('coins', () => {
  it('splits evenly and reports the remainder', () => {
    expect(splitCoins(1000, 3)).toEqual({ each: 333, remainder: 1 });
    expect(splitCoins(-1000, 3)).toEqual({ each: -333, remainder: -1 });
    expect(splitCoins(500, 0)).toEqual({ each: 0, remainder: 500 });
  });

  it('converts gold to copper', () => {
    expect(goldToCopper(12.5)).toBe(1250);
    expect(goldToCopper(null)).toBeNull();
    expect(goldToCopper(1e9)).toBeNull();
  });
});
