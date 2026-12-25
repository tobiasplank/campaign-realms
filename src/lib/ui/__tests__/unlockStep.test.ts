import { describe, expect, it } from 'vitest';
import { safeRedirectPath } from '../../http';
import { claimUnlockRedirect, forgetUnlockRedirect, isEntryStep, unlockHref } from '../unlockStep';

function memoryStore() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  };
}

describe('isEntryStep', () => {
  it('knows the steps that must not lead back into themselves', () => {
    expect(['/login/unlock', '/onboarding/vault', '/login', '/campaigns/y73hj5bsbn', '/loginish'].map(isEntryStep)).toEqual([true, true, true, false, false]);
  });
});

describe('unlockHref', () => {
  it('leads back to the exact place: path, query and hash', () => {
    const href = unlockHref({ pathname: '/campaigns/y73hj5bsbn/quests', search: '?quest=1&view=board', hash: '#notes' });
    const back = new URL(href, 'http://localhost').searchParams.get('redirect');
    expect(safeRedirectPath(back)).toBe('/campaigns/y73hj5bsbn/quests?quest=1&view=board#notes');
  });
});

describe('claimUnlockRedirect', () => {
  it('leaves an unused page once, so "Unlock later" does not loop', () => {
    const store = memoryStore();
    expect(claimUnlockRedirect(false, store)).toBe(true);
    expect(claimUnlockRedirect(false, store)).toBe(false);
  });

  it('may ask again after the keys were unlocked', () => {
    const store = memoryStore();
    claimUnlockRedirect(false, store);
    forgetUnlockRedirect(store);
    expect(claimUnlockRedirect(false, store)).toBe(true);
  });

  it('never leaves a page somebody worked on, and keeps the next visit free to ask', () => {
    const store = memoryStore();
    expect(claimUnlockRedirect(true, store)).toBe(false);
    expect(claimUnlockRedirect(false, store)).toBe(true);
  });

  it('stays when the browser blocks the storage', () => {
    expect(claimUnlockRedirect(false, null)).toBe(false);
    const blocked = {
      getItem: () => null,
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => undefined,
    };
    expect(claimUnlockRedirect(false, blocked)).toBe(false);
  });
});
