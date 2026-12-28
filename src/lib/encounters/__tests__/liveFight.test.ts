/** One loader for all islands of a page (package S4 of documentation/20261223_audit_2a_fixplan.md) */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Identity } from '../../crypto/identity';

const mocks = vi.hoisted(() => ({ load: vi.fn(), signal: null as (() => void) | null, stopped: 0 }));
const early = vi.hoisted(() => ({ waits: false }));
vi.mock('../../api/early', () => ({ waitsEarly: () => early.waits }));
vi.mock('../client', () => ({
  loadRunningEncounter: mocks.load,
  EncounterError: class extends Error {
    constructor(readonly status: number) {
      super('request failed');
    }
  },
}));
vi.mock('../../realtime/client', () => ({
  subscribeRealtime: (_campaign: string, listener: { onChange: () => void; onOpen?: () => void }) => {
    mocks.signal = listener.onChange;
    listener.onOpen?.();
    return () => void mocks.stopped++;
  },
}));

import { REVOKED_EVENT } from '../../realtime/access';
import { EncounterError } from '../client';
import { fightSnapshot, isFightStale, NO_FIGHT, reloadedFight, reloadFight, watchFight } from '../liveFight';

const identity = { userId: 'me' } as Identity;
const settle = () => vi.advanceTimersByTimeAsync(0);
let stops: (() => void)[] = [];
const watch = (listener = vi.fn()) => {
  const stop = watchFight('c', identity, listener);
  stops.push(stop);
  return { listener, stop };
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', new EventTarget());
  mocks.stopped = 0;
  let count = 0;
  mocks.load.mockReset().mockImplementation(async () => ({ run: ++count }));
});
afterEach(() => {
  for (const stop of stops) stop();
  stops = [];
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the live fight of a page', () => {
  it('loads once for every watcher and tells all of them', async () => {
    const [a, b] = [watch(), watch()];
    await settle();
    expect(mocks.load).toHaveBeenCalledTimes(1);
    expect([a.listener.mock.calls.length, b.listener.mock.calls.length]).toEqual([1, 1]);
    expect(fightSnapshot('c', 'me')).toEqual({ loaded: { run: 1 }, failed: false, denied: false });
  });

  it('waits for a load that began after the change, not for the one that runs', async () => {
    watch();
    await settle();
    const answers: (() => void)[] = [];
    mocks.load.mockImplementation(() => new Promise((resolve) => answers.push(() => resolve({ run: 'new' }))));
    reloadFight('c', 'me');
    let done = false;
    void reloadedFight('c', 'me').then(() => (done = true));
    answers[0]();
    await settle();
    expect(done).toBe(false);
    answers[1]();
    await settle();
    expect(done).toBe(true);
  });

  it('stops waiting when the load fails, and the fight counts as old then', async () => {
    watch();
    await settle();
    mocks.load.mockRejectedValueOnce(new Error('offline'));
    await reloadedFight('c', 'me');
    expect(isFightStale('c', 'me')).toBe(true);
  });

  it('waits for nothing when nobody watches the fight, or the last one leaves meanwhile', async () => {
    await reloadedFight('c', 'me');
    const { stop } = watch();
    await settle();
    let answer = () => {};
    mocks.load.mockImplementation(() => new Promise((resolve) => (answer = () => resolve({}))));
    reloadFight('c', 'me');
    const waiting = reloadedFight('c', 'me');
    stop();
    answer();
    await waiting;
  });

  it('asks once more after an answer from before the stream', async () => {
    early.waits = true;
    watch();
    await settle();
    early.waits = false;
    expect(mocks.load).toHaveBeenCalledTimes(2);
    expect(fightSnapshot('c', 'me').loaded).toEqual({ run: 2 });
  });

  it('collects the signals of one action', async () => {
    watch();
    await settle();
    mocks.signal?.();
    mocks.signal?.();
    await vi.advanceTimersByTimeAsync(300);
    expect(mocks.load).toHaveBeenCalledTimes(2);
  });

  it('never loads twice at the same time, but once more for changes during a load', async () => {
    const answers: ((value: unknown) => void)[] = [];
    mocks.load.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
    watch();
    reloadFight('c', 'me');
    reloadFight('c', 'me');
    expect(mocks.load).toHaveBeenCalledTimes(1);
    answers[0]({ run: 'a' });
    await settle();
    expect(mocks.load).toHaveBeenCalledTimes(2);
    answers[1]({ run: 'b' });
    await settle();
    expect(mocks.load).toHaveBeenCalledTimes(2);
    expect(fightSnapshot('c', 'me').loaded).toEqual({ run: 'b' });
  });

  it('asks again by itself after a failure, further apart and then once a minute', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    mocks.load.mockRejectedValue(new Error('offline'));
    watch();
    await settle();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(mocks.load).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(mocks.load).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(5_000 + 30_000 + 60_000);
    expect(mocks.load).toHaveBeenCalledTimes(5);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(mocks.load).toHaveBeenCalledTimes(15);
    quiet.mockRestore();
  });

  it('stops asking once it worked or nobody watches', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    mocks.load.mockRejectedValueOnce(new Error('offline'));
    const { stop } = watch();
    await settle();
    await vi.advanceTimersByTimeAsync(600_000);
    expect(mocks.load).toHaveBeenCalledTimes(2);
    expect(fightSnapshot('c', 'me').failed).toBe(false);
    mocks.load.mockRejectedValueOnce(new Error('offline'));
    reloadFight('c', 'me');
    await settle();
    stop();
    await vi.advanceTimersByTimeAsync(600_000);
    expect(mocks.load).toHaveBeenCalledTimes(3);
    quiet.mockRestore();
  });

  it('keeps the last fight and says so when a load fails', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    watch();
    await settle();
    mocks.load.mockRejectedValueOnce(new Error('offline'));
    reloadFight('c', 'me');
    await settle();
    expect(fightSnapshot('c', 'me')).toEqual({ loaded: { run: 1 }, failed: true, denied: false });
    quiet.mockRestore();
  });

  it('says that the newest state is missing until a load works again', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    watch();
    await settle();
    expect(isFightStale('c', 'me')).toBe(false);
    mocks.load.mockRejectedValueOnce(new Error('offline'));
    reloadFight('c', 'me');
    await settle();
    expect(isFightStale('c', 'me')).toBe(true);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(isFightStale('c', 'me')).toBe(false);
    quiet.mockRestore();
  });

  it.each([401, 403, 404])('lets go of the fight and stops asking when the answer is %i', async (status) => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { listener } = watch();
    await settle();
    mocks.load.mockRejectedValueOnce(new EncounterError(status, ''));
    reloadFight('c', 'me');
    await settle();
    expect(fightSnapshot('c', 'me')).toEqual({ loaded: null, failed: true, denied: true });
    expect(listener).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(mocks.load).toHaveBeenCalledTimes(2);
    // Someone who is let in again sees it again
    mocks.signal?.();
    await vi.advanceTimersByTimeAsync(300);
    expect(fightSnapshot('c', 'me')).toEqual({ loaded: { run: 2 }, failed: false, denied: false });
    quiet.mockRestore();
  });

  it('keeps asking after an error of the server', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    watch();
    await settle();
    mocks.load.mockRejectedValueOnce(new EncounterError(500, ''));
    reloadFight('c', 'me');
    await settle();
    expect(fightSnapshot('c', 'me')).toEqual({ loaded: { run: 1 }, failed: true, denied: false });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(mocks.load).toHaveBeenCalledTimes(3);
    quiet.mockRestore();
  });

  it('lets go of the fight when the membership ends, also while a load runs', async () => {
    const { listener } = watch();
    await settle();
    window.dispatchEvent(new CustomEvent(REVOKED_EVENT, { detail: { campaign: 'other' } }));
    expect(fightSnapshot('c', 'me').denied).toBe(false);
    const answers: ((value: unknown) => void)[] = [];
    mocks.load.mockImplementationOnce(() => new Promise((resolve) => answers.push(resolve)));
    reloadFight('c', 'me');
    window.dispatchEvent(new CustomEvent(REVOKED_EVENT, { detail: { campaign: 'c' } }));
    expect(fightSnapshot('c', 'me')).toEqual({ loaded: null, failed: true, denied: true });
    expect(listener).toHaveBeenCalledTimes(2);
    answers[0]({ run: 'late' });
    await settle();
    expect(fightSnapshot('c', 'me').loaded).toBeNull();
  });

  it('stops with the last watcher', async () => {
    const [a, b] = [watch(), watch()];
    await settle();
    a.stop();
    expect(mocks.stopped).toBe(0);
    b.stop();
    expect(mocks.stopped).toBe(1);
    expect(fightSnapshot('c', 'me')).toBe(NO_FIGHT);
  });
});
