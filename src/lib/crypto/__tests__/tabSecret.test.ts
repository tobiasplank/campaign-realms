/** Who can open the stored keys when the member does not stay signed in: the open tabs of this browser, and nobody after the last one closed. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HybridPrivateKeys, HybridPublicKeys } from '../types';

const PRIVATE: HybridPrivateKeys = { x25519PrivateKey: 'aaaa', mlkemSecretKey: 'bbbb', ed25519PrivateKey: 'cccc', mldsaSecretKey: 'dddd' };
const PUBLIC: HybridPublicKeys = { x25519PublicKey: 'e', mlkemPublicKey: 'f' };

/** What the browser keeps for all tabs */
let shared: Map<string, unknown>;
let tabs: { open: boolean }[];

/** Enough of the browser's database for one store */
const database = () => {
  const answer = (result: unknown) => {
    const request = { result, onsuccess: null as (() => void) | null };
    queueMicrotask(() => request.onsuccess?.());
    return request;
  };
  const store = {
    get: (key: string) => answer(shared.get(key)),
    put: (value: unknown, key: string) => answer(void shared.set(key, value)),
    delete: (key: string) => answer(void shared.delete(key)),
  };
  return { open: () => answer({ transaction: () => ({ objectStore: () => store }), close: () => undefined }) };
};

const CHANNELS = new Set<{ tab: { open: boolean }; onmessage: ((event: { data: unknown }) => void) | null }>();

/** A page of the app: its own memory and tab storage, the shared rest of the browser */
async function page(kept: Map<string, string> = new Map(), stays = false) {
  const tab = { open: true };
  tabs.push(tab);
  vi.resetModules();
  const storage = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value), removeItem: (key: string) => void kept.delete(key) };
  class Channel {
    tab = tab;
    onmessage: ((event: { data: unknown }) => void) | null = null;
    constructor() {
      CHANNELS.add(this);
    }
    postMessage(data: unknown) {
      for (const other of CHANNELS) if (other !== this && other.tab.open) setTimeout(() => as(other.tab, () => other.onmessage?.({ data })));
    }
    close() {
      CHANNELS.delete(this);
    }
  }
  const globals = { indexedDB: database(), sessionStorage: storage, BroadcastChannel: Channel, document: { documentElement: { dataset: { account: 'mira', ...(stays ? { stays: '' } : {}) } } } };
  GLOBALS.set(tab, globals);
  enter(tab);
  const session = await import('../identitySession');
  // As every page does (BaseDocument.astro)
  (await import('../tabSecret')).answerNewTabs();
  return { tab, kept, session, close: () => void (tab.open = false), in: <T>(run: () => Promise<T>) => (enter(tab), run()) };
}

const GLOBALS = new Map<object, Record<string, unknown>>();
const enter = (tab: object) => Object.entries(GLOBALS.get(tab) ?? {}).forEach(([name, value]) => vi.stubGlobal(name, value));
let current: object | null = null;
/** A message is handled with the storage of the tab it reaches */
function as(tab: object, run: () => void) {
  const before = current ?? tabs.at(-1);
  enter(tab);
  run();
  if (before) enter(before);
}

beforeEach(() => {
  shared = new Map();
  tabs = [];
  current = null;
});
afterEach(() => {
  CHANNELS.clear();
  GLOBALS.clear();
  vi.unstubAllGlobals();
});

describe('the unlocked vault', () => {
  it('stays open on the next page of the same tab', async () => {
    const first = await page();
    await first.session.saveIdentitySession('mira', PRIVATE, PUBLIC);
    first.close();
    const next = await page(first.kept);
    expect(await next.session.restoreIdentitySession('mira')).toBe(true);
  });

  it('opens in another tab as long as one is there', async () => {
    const first = await page();
    await first.session.saveIdentitySession('mira', PRIVATE, PUBLIC);
    const other = await page();
    expect(await other.session.restoreIdentitySession('mira')).toBe(true);
    // From now on it needs nobody
    first.close();
    other.close();
    expect(await (await page(other.kept)).session.restoreIdentitySession('mira')).toBe(true);
  });

  it('opens for nobody after the last tab closed', async () => {
    const first = await page();
    await first.session.saveIdentitySession('mira', PRIVATE, PUBLIC);
    first.close();
    expect(shared.size).toBe(2);
    expect(await (await page()).session.restoreIdentitySession('mira')).toBe(false);
    // Nor for a tab with a secret of its own from before
    expect(await (await page(new Map([['campaign-realms.tab-secret', btoa('x'.repeat(32))]]))).session.restoreIdentitySession('mira')).toBe(false);
  });

  it('outlives the tabs when the member stays signed in', async () => {
    const first = await page(new Map(), true);
    await first.session.saveIdentitySession('mira', PRIVATE, PUBLIC);
    expect(first.kept.size).toBe(0);
    first.close();
    expect(await (await page(new Map(), true)).session.restoreIdentitySession('mira')).toBe(true);
  });

  it('leaves nothing behind when it is locked', async () => {
    const first = await page();
    await first.session.saveIdentitySession('mira', PRIVATE, PUBLIC);
    await first.session.clearIdentitySession(false);
    expect([shared.size, first.kept.size]).toEqual([0, 0]);
  });
});
