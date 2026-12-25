/** One loader for all islands of a page (package S4 of documentation/20261223_audit_2a_fixplan.md) */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Identity } from '../../crypto/identity';

const mocks = vi.hoisted(() => ({ load: vi.fn(), signal: null as (() => void) | null, stopped: 0 }));
const early = vi.hoisted(() => ({ waits: false }));
vi.mock('../../api/early', () => ({ waitsEarly: () => early.waits }));
vi.mock('../client', () => ({ loadRunningEncounter: mocks.load }));
vi.mock('../../realtime/client', () => ({
  subscribeRealtime: (_campaign: string, listener: { onChange: () => void; onOpen?: () => void }) => {
    mocks.signal = listener.onChange;
    listener.onOpen?.();
    return () => void mocks.stopped++;
  },
}));

import { fightSnapshot, NO_FIGHT, reloadFight, watchFight } from '../liveFight';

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
  mocks.stopped = 0;
  let count = 0;
  mocks.load.mockReset().mockImplementation(async () => ({ run: ++count }));
});
afterEach(() => {
  for (const stop of stops) stop();
  stops = [];
  vi.useRealTimers();
});

describe('the live fight of a page', () => {
  it('loads once for every watcher and tells all of them', async () => {
    const [a, b] = [watch(), watch()];
    await settle();
    expect(mocks.load).toHaveBeenCalledTimes(1);
    expect([a.listener.mock.calls.length, b.listener.mock.calls.length]).toEqual([1, 1]);
    expect(fightSnapshot('c', 'me')).toEqual({ loaded: { run: 1 }, failed: false });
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

  it('asks again by itself after a failure, a few times and further apart', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    mocks.load.mockRejectedValue(new Error('offline'));
    watch();
    await settle();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(mocks.load).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(mocks.load).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(mocks.load).toHaveBeenCalledTimes(5);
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
    expect(fightSnapshot('c', 'me')).toEqual({ loaded: { run: 1 }, failed: true });
    quiet.mockRestore();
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
