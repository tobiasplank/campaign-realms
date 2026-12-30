import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { characterChannel, inOneWindow, isStoredHere } from '../playLock';
import { AGAIN_MS, START_MS, watchChanges } from '../waitingChanges';

describe('changes of a DM role that wait for an own character', () => {
  let left = 0;
  let sheetOpen = false;
  let works = true;
  const calls = { asked: 0, taken: 0 };
  const watch = () =>
    watchChanges({
      waits: async () => (calls.asked++, left > 0),
      elsewhere: async () => sheetOpen,
      takeOver: async () => {
        calls.taken++;
        if (!works) throw new Error('offline');
        left = 0;
      },
    });
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('document', { hidden: false });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    [left, sheetOpen, works] = [1, false, true];
    Object.assign(calls, { asked: 0, taken: 0 });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('are taken over once, then nothing is asked for any more', async () => {
    watch().look();
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(calls).toEqual({ asked: 2, taken: 1 });
  });

  it('cost one question when nothing waits', async () => {
    left = 0;
    watch().look();
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(calls).toEqual({ asked: 1, taken: 0 });
  });

  it('are left to the open sheet, and taken over when it closed before', async () => {
    sheetOpen = true;
    watch().look();
    await vi.advanceTimersByTimeAsync(START_MS + 100);
    expect(calls).toEqual({ asked: 1, taken: 0 });
    sheetOpen = false;
    await vi.advanceTimersByTimeAsync(AGAIN_MS[0] + START_MS);
    expect(calls.taken).toBe(1);
  });

  it('are taken over within seconds when the page left before still had the character', async () => {
    sheetOpen = true;
    watch().look();
    await vi.advanceTimersByTimeAsync(START_MS + 500);
    sheetOpen = false;
    await vi.advanceTimersByTimeAsync(4_000);
    expect(calls.taken).toBe(1);
  });

  it('are tried again after a failure, at once when a signal comes', async () => {
    works = false;
    const { look } = watch();
    look();
    await vi.advanceTimersByTimeAsync(START_MS + 100);
    expect(calls.taken).toBe(1);
    works = true;
    look();
    await vi.advanceTimersByTimeAsync(START_MS + 100);
    expect([calls.taken, left]).toEqual([2, 0]);
  });

  it('are not touched after the page left', async () => {
    const { look, stop } = watch();
    look();
    stop();
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(calls).toEqual({ asked: 0, taken: 0 });
  });
});

describe('isStoredHere', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('tells whether a page holds the lock of the character', async () => {
    const held = new Set(['realm-play:character:a']);
    vi.stubGlobal('BroadcastChannel', class {});
    vi.stubGlobal('navigator', { locks: { request: async (name: string, _options: unknown, start: (lock: unknown) => unknown) => start(held.has(name) ? null : {}) } });
    expect([await isStoredHere(characterChannel('a')), await isStoredHere(characterChannel('b'))]).toEqual([true, false]);
  });

  it('lets one window take over, the others leave it to that one', async () => {
    const held = new Set<string>();
    vi.stubGlobal('BroadcastChannel', class {});
    const request = async (name: string, _options: unknown, start: (lock: unknown) => unknown) => {
      if (held.has(name)) return start(null);
      held.add(name);
      await start({});
      held.delete(name);
    };
    vi.stubGlobal('navigator', { locks: { request } });
    let [ran, end] = [0, () => {}];
    const take = () => inOneWindow(characterChannel('a'), () => new Promise((resolve) => (ran++, (end = resolve))));
    const first = take();
    await take();
    expect(ran).toBe(1);
    end();
    await first;
    void take();
    expect(ran).toBe(2);
  });

  it('says no where the browser has no locks, and takes over in every window', async () => {
    vi.stubGlobal('navigator', {});
    const run = vi.fn(async () => undefined);
    expect(await isStoredHere(characterChannel('a'))).toBe(false);
    await inOneWindow(characterChannel('a'), run);
    expect(run).toHaveBeenCalledOnce();
  });
});
