import { describe, expect, it } from 'vitest';
import { evenPercents, percentsValid, shareAmount, shareCoins, shareItem } from '../distribution';
import { defaultCurrencyBook } from '../currency';

const book = defaultCurrencyBook();
const ids = ['a', 'b', 'c'];

describe('shareAmount', () => {
  it('gives each the same, splits evenly with a remainder, by percent and individually', () => {
    expect(shareAmount(100, ids, 'each')).toEqual({ shares: { a: 100, b: 100, c: 100 }, remainder: 0 });
    expect(shareAmount(100, ids, 'equal')).toEqual({ shares: { a: 33, b: 33, c: 33 }, remainder: 1 });
    expect(shareAmount(100, ids, 'percent', { a: 50, b: 30, c: 20 })).toEqual({ shares: { a: 50, b: 30, c: 20 }, remainder: 0 });
    expect(shareAmount(0, ids, 'individual', {}, { a: 5, b: null, c: 2 })).toEqual({ shares: { a: 5, b: 0, c: 2 }, remainder: 0 });
  });

  it('checks percentages and suggests even ones', () => {
    expect(percentsValid(ids, { a: 50, b: 50, c: 0 })).toBe(true);
    expect(percentsValid(ids, { a: 50, b: 40 })).toBe(false);
    expect(evenPercents(ids)).toEqual({ a: 34, b: 33, c: 33 });
  });
});

describe('shareCoins', () => {
  it('splits into the largest coins without electrum and keeps the remainder', () => {
    const { shares, remainder } = shareCoins({ 'srd:gp': 7, 'srd:sp': 3 }, ['a', 'b'], 'equal', book);
    expect(shares.a).toEqual({ 'srd:gp': 3, 'srd:sp': 6, 'srd:cp': 5 });
    expect(remainder).toEqual({});
  });

  it('splits by percent per currency', () => {
    const { shares, remainder } = shareCoins({ 'srd:gp': 10 }, ['a', 'b', 'c'], 'percent', book, { a: 50, b: 25, c: 25 });
    expect(shares).toEqual({ a: { 'srd:gp': 5 }, b: { 'srd:gp': 2, 'srd:sp': 5 }, c: { 'srd:gp': 2, 'srd:sp': 5 } });
    expect(remainder).toEqual({});
    expect(shareCoins({ 'srd:cp': 10 }, ids, 'percent', book, evenPercents(ids)).remainder).toEqual({ srd: 1 });
  });
});

describe('shareItem', () => {
  it('shares quantities of one item', () => {
    expect(shareItem(20, ids, 'equal')).toEqual({ shares: { a: 6, b: 6, c: 6 }, remainder: 2 });
    expect(shareItem(1, ids, 'each').shares).toEqual({ a: 1, b: 1, c: 1 });
  });
});
