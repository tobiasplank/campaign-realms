import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closedOffers, rememberClosed } from '../closedOffers';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const stored = new Map<string, string>();

beforeEach(() => {
  stored.clear();
  vi.stubGlobal('window', { localStorage: { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => void stored.set(key, value) } });
});
afterEach(() => vi.unstubAllGlobals());

describe('offers whose hint was closed', () => {
  it('keeps the newest ones, for each member', () => {
    for (let n = 0; n < 60; n++) rememberClosed('mira', id(n));
    const closed = closedOffers('mira');
    expect([closed.size, closed.has(id(9)), closed.has(id(10)), closed.has(id(59)), closedOffers('jonas').size]).toEqual([50, false, true, true, 0]);
  });
  it('reads anything else as nothing', () => {
    for (const value of ['{', '{"a":1}', '["x",1]']) {
      stored.set('realm-offers-closed:mira', value);
      expect(closedOffers('mira').size).toBe(0);
    }
  });
});
