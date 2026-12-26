/** A page of one account never acts for another one that signed in meanwhile (accountGuard.ts, accountChange.ts) */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ACCOUNT_CHANGED_HEADER, ACCOUNT_HEADER, refusesAccount } from '../accountGuard';

const [ANNA, BEN] = ['0193a1b2-0000-7000-8000-0000000000aa', '0193a1b2-0000-7000-8000-0000000000bb'];

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('refusesAccount', () => {
  it('refuses pages of another account, reading and writing alike', () => {
    expect(refusesAccount('/api/campaigns/x/keys', ANNA, BEN)).toBe(true);
    expect(refusesAccount('/api/campaigns/x/keys', ANNA, ANNA)).toBe(false);
  });

  it('leaves alone who names nobody, is signed out, or signs in and out', () => {
    expect(refusesAccount('/api/campaigns/x/keys', null, BEN)).toBe(false);
    expect(refusesAccount('/api/campaigns/x/keys', ANNA, null)).toBe(false);
    for (const path of ['/api/auth/logout', '/api/bug-reports', '/api/feedback', '/campaigns']) expect(refusesAccount(path, ANNA, BEN)).toBe(false);
  });
});

/** The modules keep what happened to the page, so every test gets its own */
async function page() {
  const heard = vi.fn();
  const target = new EventTarget();
  vi.stubGlobal('window', target);
  const change = await import('../../crypto/accountChange');
  target.addEventListener(change.ACCOUNT_CHANGED_EVENT, heard);
  const { cryptoMemoryStore } = await import('../../crypto/memoryStore');
  const { apiFetch } = await import('../../api/request');
  return { heard, store: cryptoMemoryStore, apiFetch, hasAccountChanged: change.hasAccountChanged };
}
const noKeys = { x25519PrivateKey: '', mlkemSecretKey: '' } as never;

describe('a page whose account changed', () => {
  it('names its account, drops its keys at the refusal and sends nothing more', async () => {
    const send = vi.fn<typeof fetch>(async () => new Response('{}', { status: 403, headers: { [ACCOUNT_CHANGED_HEADER]: '1' } }));
    vi.stubGlobal('fetch', send);
    const { heard, store, apiFetch, hasAccountChanged } = await page();
    store.setIdentity(ANNA, noKeys, noKeys);
    await apiFetch('/api/x');
    expect(new Headers(send.mock.calls[0]?.[1]?.headers).get(ACCOUNT_HEADER)).toBe(ANNA);
    expect([hasAccountChanged(), store.isUnlocked()]).toEqual([true, false]);
    expect((await apiFetch('/api/x', { method: 'POST' })).status).toBe(403);
    expect(send).toHaveBeenCalledTimes(1);
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('stays as it is after any other refusal', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 403 })));
    const { heard, store, apiFetch } = await page();
    store.setIdentity(ANNA, noKeys, noKeys);
    await apiFetch('/api/x');
    expect([store.isUnlocked(), heard.mock.calls.length]).toEqual([true, 0]);
  });

  it('hears of it from the tab where the other account unlocked, also while locked itself', async () => {
    const channels: { onmessage: ((event: { data: unknown }) => void) | null }[] = [];
    vi.stubGlobal('BroadcastChannel', class { onmessage = null; constructor() { channels.push(this); } postMessage() {} });
    vi.stubGlobal('sessionStorage', { getItem: () => null });
    const { heard, hasAccountChanged } = await page();
    const { restoreIdentitySession } = await import('../../crypto/identitySession');
    await restoreIdentitySession(ANNA);
    channels[0].onmessage?.({ data: { type: 'unlocked', userId: ANNA } });
    expect(hasAccountChanged()).toBe(false);
    channels[0].onmessage?.({ data: { type: 'unlocked', userId: BEN } });
    expect([hasAccountChanged(), heard.mock.calls.length]).toEqual([true, 1]);
  });

  it('never takes the keys of one account for those of another', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 500 })));
    const { store } = await page();
    const { loadIdentityState } = await import('../../crypto/identity');
    const all = { ed25519PublicKey: 'a', mldsaPublicKey: 'a', ed25519PrivateKey: 'a', mldsaSecretKey: 'a' } as never;
    store.setIdentity(BEN, all, all);
    expect((await loadIdentityState(BEN)).state).toBe('unlocked');
    await expect(loadIdentityState(ANNA)).rejects.toThrow();
  });
});
