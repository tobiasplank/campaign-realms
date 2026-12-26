import { afterEach, describe, expect, it, vi } from 'vitest';
import { sourceToBook, storeLootPrefill } from '../lootPrefill';
import { takeLootPrefill } from '../lootPrefillRead';

const C = 'campaign-1';

function stubStorage() {
  const store = new Map<string, string>();
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  });
}

afterEach(() => vi.unstubAllGlobals());

describe('loot prefill', () => {
  it('keeps coin keys of any currency, old standard coin ids and per-person rewards', () => {
    stubStorage();
    storeLootPrefill(C, { v: 1, title: 'Rats', characters: ['a'], xp: 10, gear: [], coins: { 'elven:crown': 2, gp: 5 }, share: 'each' });
    expect(takeLootPrefill(C)).toMatchObject({ coins: { 'elven:crown': 2, gp: 5 }, share: 'each' });
    expect(takeLootPrefill(C)).toBeNull();
  });

  it('drops malformed coins and unknown shares', () => {
    stubStorage();
    sessionStorage.setItem(`realm-loot:${C}`, JSON.stringify({ v: 1, title: 'Rats', characters: [], xp: 0, gear: [], coins: { 'Bad Key': 2, 'a:b:c': 1, gp: 1 }, share: 'all' }));
    const loot = takeLootPrefill(C);
    expect(loot?.coins).toEqual({ gp: 1 });
    expect(loot?.share).toBeUndefined();
  });

  it('carries the booking of quest parts or a plundered shop, and drops malformed ones', () => {
    stubStorage();
    const quest = '01a240e4-26d7-79b3-b850-bfdd13a7bc1d';
    storeLootPrefill(C, { v: 1, title: 'Reward', characters: [], xp: 0, gear: [], booking: { kind: 'quest', questId: quest, parts: ['advance', 'o1'], status: 'completed' } });
    expect(takeLootPrefill(C)?.booking).toEqual({ kind: 'quest', questId: quest, parts: ['advance', 'o1'], status: 'completed' });
    storeLootPrefill(C, { v: 1, title: 'Plunder', characters: [], xp: 0, gear: [], booking: { kind: 'shop', shopId: quest } });
    expect(takeLootPrefill(C)?.booking).toEqual({ kind: 'shop', shopId: quest });
    for (const booking of [{ kind: 'shop', shopId: 'x' }, { kind: 'quest', questId: quest, parts: [] }, { kind: 'other' }]) {
      sessionStorage.setItem(`realm-loot:${C}`, JSON.stringify({ v: 1, title: 'x', characters: [], xp: 0, gear: [], booking }));
      expect(takeLootPrefill(C)?.booking).toBeUndefined();
    }
    sessionStorage.setItem(`realm-loot:${C}`, JSON.stringify({ v: 1, title: 'x', characters: [], xp: 0, gear: [], booking: { kind: 'quest', questId: quest, parts: ['o1'], status: 'draft' } }));
    expect(takeLootPrefill(C)?.booking).toEqual({ kind: 'quest', questId: quest, parts: ['o1'] });
  });

  it('books the source only when something is handed out', () => {
    const shop = { kind: 'shop' as const, shopId: '01a240e4-26d7-79b3-b850-bfdd13a7bc1d' };
    const quest = { kind: 'quest' as const, questId: shop.shopId, parts: ['o1'] };
    for (const booking of [shop, quest]) {
      expect(sourceToBook({ booking }, 'give')).toEqual(booking);
      expect(sourceToBook({ booking }, 'take')).toBeNull();
    }
    expect(sourceToBook({}, 'give')).toBeNull();
    expect(sourceToBook(null, 'give')).toBeNull();
  });
});
