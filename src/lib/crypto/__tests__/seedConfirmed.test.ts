import { afterEach, expect, it, vi } from 'vitest';
import { forgetSeedUnconfirmed, isSeedUnconfirmed, noteSeedUnconfirmed } from '../seedConfirmed';

afterEach(() => vi.unstubAllGlobals());

it('remembers unconfirmed words for one account until they are settled', () => {
  const stored = new Map<string, string>();
  vi.stubGlobal('window', { localStorage: { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => stored.set(key, value), removeItem: (key: string) => stored.delete(key) } });
  noteSeedUnconfirmed('ann');
  expect([isSeedUnconfirmed('ann'), isSeedUnconfirmed('ben')]).toEqual([true, false]);
  forgetSeedUnconfirmed('ann');
  expect([isSeedUnconfirmed('ann'), stored.size]).toEqual([false, 0]);
});

it('goes on without storage', () => {
  vi.stubGlobal('window', {});
  noteSeedUnconfirmed('ann');
  expect(isSeedUnconfirmed('ann')).toBe(false);
});
