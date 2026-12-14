import { afterEach, describe, expect, it, vi } from 'vitest';
import { storeLootPrefill, takeLootPrefill } from '../loot';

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
});
