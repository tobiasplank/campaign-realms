import { describe, expect, it } from 'vitest';
import {
  STANDARD_VALUES,
  addPurses,
  purseDelta,
  defaultCurrencyBook,
  exchangeCoins,
  isEvenExchange,
  largestCoins,
  mainCoin,
  parseCurrencyBook,
  purseValue,
  splitPurse,
  takeFromPurse,
  totalText,
  viewPurse,
  type Currency,
  type CurrencyBook,
} from '../currency';

const book = defaultCurrencyBook();
const srd = book.currencies[0];
const crowns: Currency = {
  id: 'crowns',
  name: 'Elven crowns',
  rate: { copper: 25, units: 1 },
  coins: [
    { id: 'leaf', name: 'Leaf', abbr: 'L', value: 1, icon: { kind: 'set', name: 'gem', tone: 'neutral' } },
    { id: 'crown', name: 'Crown', abbr: 'C', value: 12, icon: { kind: 'set', name: 'crown', tone: 'gold' } },
  ],
};
const both: CurrencyBook = { ...book, currencies: [srd, crowns] };

describe('standard currency', () => {
  it('follows SRD 5.2.1: 1 PP = 10 GP, 1 GP = 2 EP = 10 SP = 100 CP', () => {
    expect(STANDARD_VALUES.pp / STANDARD_VALUES.gp).toBe(10);
    expect(STANDARD_VALUES.gp / STANDARD_VALUES.ep).toBe(2);
    expect(STANDARD_VALUES.gp / STANDARD_VALUES.sp).toBe(10);
    expect(STANDARD_VALUES.gp / STANDARD_VALUES.cp).toBe(100);
    expect(parseCurrencyBook(book)).toEqual(book);
  });
});

describe('parseCurrencyBook', () => {
  it('accepts own currencies and rejects books without the standard or a coin of value 1', () => {
    expect(parseCurrencyBook(both)).toEqual(both);
    expect(parseCurrencyBook({ ...book, currencies: [crowns] })).toBeNull();
    const noUnit = { ...crowns, coins: [{ ...crowns.coins[1] }] };
    expect(parseCurrencyBook({ ...book, currencies: [srd, noUnit] })).toBeNull();
    const archivedUnit = { ...crowns, coins: [{ ...crowns.coins[0], archived: true }, crowns.coins[1]] };
    expect(parseCurrencyBook({ ...book, currencies: [srd, archivedUnit] })).toBeNull();
  });
});

describe('coins', () => {
  it('splits values into the largest coins, electrum included', () => {
    // Electrum is skipped for change and shares
    expect(largestCoins(1563, srd)).toEqual({ 'srd:pp': 1, 'srd:gp': 5, 'srd:sp': 6, 'srd:cp': 3 });
    expect(largestCoins(365, srd)).toEqual({ 'srd:gp': 3, 'srd:sp': 6, 'srd:cp': 5 });
    expect(purseValue({ 'srd:gp': 3, 'srd:sp': 5, 'crowns:leaf': 9 }, srd)).toBe(350);
  });

  it('takes the coins held first', () => {
    expect(takeFromPurse({ 'srd:gp': 10 }, { 'srd:gp': 4 }, book)).toEqual({ 'srd:gp': -4 });
  });

  it('pays missing coins with smaller ones first and gives change in the largest coins', () => {
    // 5 GP from 80 SP: 50 SP go
    expect(takeFromPurse({ 'srd:sp': 80 }, { 'srd:gp': 5 }, book)).toEqual({ 'srd:sp': -50 });
    // 1 GP from 1 PP: the platinum piece goes, 9 GP come back
    expect(takeFromPurse({ 'srd:pp': 1 }, { 'srd:gp': 1 }, book)).toEqual({ 'srd:pp': -1, 'srd:gp': 9 });
    // 3 SP from 2 SP and 1 EP: both silver and the electrum go, 4 SP come back (net -2 SP... checked by value)
    const change = takeFromPurse({ 'srd:sp': 2, 'srd:ep': 1 }, { 'srd:sp': 3 }, book);
    expect(change && purseValue(change, srd)).toBe(-30);
    expect(addPurses({ 'srd:sp': 2, 'srd:ep': 1 }, change ?? {})).toEqual({ 'srd:sp': 4 });
  });

  it('refuses when the currency does not cover the amount', () => {
    expect(takeFromPurse({ 'srd:sp': 40, 'crowns:crown': 99 }, { 'srd:gp': 5 }, both)).toBeNull();
  });

  it('splits a sum into the largest coins and keeps the remainder', () => {
    const { share, remainder } = splitPurse({ 'srd:gp': 10 }, 3, book);
    expect(share).toEqual({ 'srd:gp': 3, 'srd:sp': 3, 'srd:cp': 3 });
    expect(remainder).toEqual({ srd: 1 });
  });

  it('converts between currencies exactly and recognizes even exchanges', () => {
    // 1 crown = 12 leaves = 300 copper = 3 GP
    expect(isEvenExchange({ 'srd:sp': -10, 'srd:gp': 1 }, book)).toBe(true);
    expect(isEvenExchange({ 'srd:sp': -9, 'srd:gp': 1 }, book)).toBe(false);
    expect(isEvenExchange({ 'srd:gp': -3, 'crowns:crown': 1 }, both)).toBe(false);
  });
});

describe('exchangeCoins', () => {
  it('swaps coins at their value and returns what is left in the largest coins', () => {
    const srdBook = defaultCurrencyBook();
    const standard = srdBook.currencies[0];
    expect(exchangeCoins(standard, 'sp', 25, 'gp')).toEqual({ 'srd:sp': -20, 'srd:gp': 2 });
    expect(exchangeCoins(standard, 'gp', 1, 'ep')).toEqual({ 'srd:gp': -1, 'srd:ep': 2 });
    expect(exchangeCoins(standard, 'cp', 5, 'gp')).toBeNull();
    expect(isEvenExchange(exchangeCoins(standard, 'pp', 3, 'sp') ?? {}, srdBook)).toBe(true);
  });
});

describe('purseDelta', () => {
  it('changes only the named coins, up and down, never below zero', () => {
    expect(purseDelta({ 'srd:gp': 10, 'srd:sp': 4 }, { 'srd:gp': 25, 'srd:sp': 0, 'srd:cp': 7 })).toEqual({ 'srd:gp': 15, 'srd:sp': -4, 'srd:cp': 7 });
    expect(purseDelta({ 'srd:gp': 10 }, { 'srd:gp': 10 })).toEqual({});
    expect(purseDelta({ 'srd:gp': 3 }, { 'srd:gp': -5 })).toEqual({ 'srd:gp': -3 });
  });
});

describe('a purse seen one currency at a time', () => {
  const both: CurrencyBook = { ...book, currencies: [srd, crowns] };

  it('shows the first held currency and names the others that are held', () => {
    const coins = { 'srd:gp': 3, 'crowns:leaf': 2 };
    expect(viewPurse(coins, both, null)).toMatchObject({ current: srd, shown: { 'srd:gp': 3 }, others: [crowns] });
    expect(viewPurse(coins, both, 'crowns')).toMatchObject({ current: crowns, shown: { 'crowns:leaf': 2 }, others: [srd] });
    expect(viewPurse({ 'crowns:leaf': 2 }, both, null)).toMatchObject({ current: crowns, others: [] });
    expect(viewPurse({ 'crowns:leaf': 2 }, both, 'srd').shown).toEqual({});
  });

  it('never hides coins the book does not know', () => {
    expect(viewPurse({ 'crowns:leaf': 2 }, book, null)).toMatchObject({ current: srd, shown: { 'crowns:leaf': 2 }, others: [] });
  });

  it('writes totals in a coin that is still in use, and tiny ones not as nothing', () => {
    const top = [...crowns.coins].sort((a, b) => b.value - a.value)[0];
    const archived = { ...crowns, coins: crowns.coins.map((coin) => (coin === top ? { ...coin, archived: true as const } : coin)) };
    expect(mainCoin(srd)?.id).toBe('gp');
    expect(mainCoin(crowns)).toBe(top);
    expect(mainCoin(archived)?.id).not.toBe(top.id);
    expect(mainCoin({ ...crowns, coins: crowns.coins.map((coin) => ({ ...coin, archived: true as const })) })?.id).toBe(top.id);
    expect(totalText(0.001, 'en')).toBe('0.001');
    expect(totalText(68.77, 'de')).toBe('68,77');
    expect(totalText(5, 'en')).toBe('5');
  });
});
