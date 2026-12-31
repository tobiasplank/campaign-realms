/** Haggling results stay for the tab, each with its shop, character and item */
import { describe, expect, it } from 'vitest';
import { haggleOutcome, haggleTotals, parseHaggled, readHaggled, storeHaggled } from '../haggled';

function memory() {
  const kept = new Map<string, string>();
  return { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) };
}

describe('haggling after the page is loaded again', () => {
  it('keeps discount and surcharge', () => {
    const store = memory();
    storeHaggled(() => store, 'shop', 'bram', { 'buy:rope': 21, 'buy:lamp': 4 });
    expect(haggleTotals(readHaggled(() => store, 'shop', 'bram'))).toEqual({ 'buy:rope': 21, 'buy:lamp': 4 });
  });
  it('counts for this shop and this character only', () => {
    const store = memory();
    storeHaggled(() => store, 'shop', 'bram', { 'buy:rope': 21 });
    expect([readHaggled(() => store, 'other', 'bram'), readHaggled(() => store, 'shop', 'elowen')]).toEqual([{}, {}]);
  });
  it('reads an older entry as tried, without a result', () => {
    const old = parseHaggled('{"buy:rope":true,"buy:lamp":12}');
    expect(Object.keys(old)).toEqual(['buy:rope', 'buy:lamp']);
    expect(haggleTotals(old)).toEqual({ 'buy:lamp': 12 });
  });
  it('gives no new try for a total no check can have', () => {
    const odd = parseHaggled('{"buy:rope":900,"buy:lamp":"12","buy:oil":1.5}');
    expect([Object.keys(odd).length, haggleTotals(odd)]).toEqual([3, {}]);
  });
  it('is empty when nothing can be read', () => {
    const closed = () => {
      throw new Error('SecurityError');
    };
    expect([parseHaggled(null), parseHaggled('no'), parseHaggled('[1]'), parseHaggled('null'), readHaggled(closed, 'shop', 'bram')]).toEqual([{}, {}, {}, {}, {}]);
    expect(() => storeHaggled(closed, 'shop', 'bram', {})).not.toThrow();
  });
});

describe('what the customer reads about a check', () => {
  it('names no change where rounding swallows it, for discount and surcharge', () => {
    expect([haggleOutcome(-5, 1, 1), haggleOutcome(10, 1, 1)]).toEqual(['same', 'same']);
  });

  it('tells better, worse and unchanged apart', () => {
    expect([haggleOutcome(-5, 100, 95), haggleOutcome(10, 100, 110), haggleOutcome(0, 100, 100)]).toEqual(['better', 'worse', 'stays']);
  });
});
