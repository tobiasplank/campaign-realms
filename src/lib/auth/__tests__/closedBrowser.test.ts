/** A browser that was closed ends a sign-in that should not outlast it; nothing else does. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CLOSED_AFTER_MS, isComputer, LAST_OPEN_KEY, wasClosed, watchClosedBrowser } from '../closedBrowser';

const calls = vi.hoisted(() => ({ fetch: vi.fn(async () => new Response('{}', { status: 200 })), end: vi.fn() }));
vi.mock('../../api/request', () => ({ apiFetch: calls.fetch }));
vi.mock('../../crypto/sessionEnd', () => ({ announceSessionEnd: calls.end }));

const NOW = 1_800_000_000_000;
const open = (at: number, of = 'mine') => JSON.stringify({ of, at });
const DESKTOP = { userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/150', platform: 'Linux x86_64', maxTouchPoints: 0 };

it('takes a browser for closed only after five minutes, and only for the same sign-in', () => {
  expect(wasClosed(open(NOW - CLOSED_AFTER_MS), 'mine', NOW)).toBe(false);
  expect(wasClosed(open(NOW - CLOSED_AFTER_MS - 1), 'mine', NOW)).toBe(true);
  expect(wasClosed(open(NOW - CLOSED_AFTER_MS - 1, 'earlier'), 'mine', NOW)).toBe(false);
  // The clock was set back
  expect(wasClosed(open(NOW + 60_000), 'mine', NOW)).toBe(false);
  for (const broken of [null, '', '{', '[]', '{"of":"mine"}', '{"of":"mine","at":"1"}', '{"of":"mine","at":1,"x":1}']) expect(wasClosed(broken, 'mine', NOW)).toBe(false);
});

it('leaves phones and tablets alone', () => {
  expect(isComputer(DESKTOP)).toBe(true);
  expect(isComputer({ ...DESKTOP, platform: 'Win32', maxTouchPoints: 10 })).toBe(true);
  expect(isComputer({ ...DESKTOP, platform: 'MacIntel' })).toBe(true);
  expect(isComputer({ ...DESKTOP, platform: 'MacIntel', maxTouchPoints: 5 })).toBe(false);
  expect(isComputer({ ...DESKTOP, userAgent: 'Mozilla/5.0 (Linux; Android 16; Pixel 10) Chrome/150 Mobile' })).toBe(false);
  expect(isComputer({ ...DESKTOP, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 20_0 like Mac OS X)' })).toBe(false);
});

describe('a page that starts', () => {
  let stored: Map<string, string>;
  let held: { name: string }[];
  const root = { style: { visibility: '' } };
  const documentLike = { documentElement: root, addEventListener: vi.fn(), wasDiscarded: false };
  const start = async (minutes: number | null, signIn: string | undefined = 'mine') => {
    if (minutes !== null) stored.set(LAST_OPEN_KEY, open(NOW - minutes * 60_000));
    root.style.visibility = 'hidden';
    await watchClosedBrowser(signIn);
    return calls.end.mock.calls.length > 0 ? 'signs out' : 'stays';
  };

  beforeEach(() => {
    vi.useFakeTimers({ now: NOW });
    stored = new Map();
    held = [];
    documentLike.wasDiscarded = false;
    vi.clearAllMocks();
    vi.stubGlobal('localStorage', { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => void stored.set(key, value), removeItem: (key: string) => void stored.delete(key) });
    vi.stubGlobal('document', documentLike);
    vi.stubGlobal('window', { setInterval: vi.fn(), addEventListener: vi.fn() });
    vi.stubGlobal('navigator', { ...DESKTOP, locks: { query: async () => ({ held }), request: vi.fn(async () => undefined) } });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('signs out after the browser was closed, and stays hidden until it is gone', async () => {
    expect(await start(6)).toBe('signs out');
    expect(calls.fetch).toHaveBeenCalledWith('/api/auth/logout', expect.objectContaining({ method: 'POST' }));
    expect(root.style.visibility).toBe('hidden');
    // The next one that starts with it does the same
    expect(stored.get(LAST_OPEN_KEY)).toBe(open(NOW - 6 * 60_000));
  });

  it('forgets when a page was open last once nobody is signed in', async () => {
    stored.set(LAST_OPEN_KEY, open(NOW - 60_000));
    root.style.visibility = 'hidden';
    await watchClosedBrowser(undefined);
    expect([stored.has(LAST_OPEN_KEY), root.style.visibility, calls.fetch.mock.calls.length]).toEqual([false, '', 0]);
  });

  it('stays after a reload or a link, beside another page, at the first visit and when the browser only put it to sleep', async () => {
    expect([await start(0), await start(4), await start(null, 'new')]).toEqual(['stays', 'stays', 'stays']);
    held = [{ name: 'campaign-realms.open-page' }];
    expect(await start(60)).toBe('stays');
    held = [];
    documentLike.wasDiscarded = true;
    expect(await start(60)).toBe('stays');
    expect(root.style.visibility).toBe('');
    expect(stored.get(LAST_OPEN_KEY)).toBe(open(NOW));
  });

  it('only forgets when a page was open last for members who stay signed in', async () => {
    expect(await start(60, '')).toBe('stays');
    expect(stored.has(LAST_OPEN_KEY)).toBe(false);
  });

  it('shows the page again on a phone that called itself a computer before', async () => {
    vi.stubGlobal('navigator', { ...DESKTOP, userAgent: 'Mozilla/5.0 (Linux; Android 16; Pixel 10) Chrome/150 Mobile', locks: navigator.locks });
    expect(await start(60)).toBe('stays');
    expect(root.style.visibility).toBe('');
  });

  it('shows the page again when signing out fails', async () => {
    const told = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    calls.fetch.mockResolvedValueOnce(new Response('{}', { status: 500 }));
    expect(await start(60)).toBe('stays');
    expect(root.style.visibility).toBe('');
    told.mockRestore();
  });
});
