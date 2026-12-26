/** The live stream comes back after the browser gave up on it, and stays away from people who may not listen */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

class FakeSource extends EventTarget {
  static readonly CLOSED = 2;
  static all: FakeSource[] = [];
  readyState = 0;
  constructor(readonly url: string) {
    super();
    FakeSource.all.push(this);
  }
  opens() {
    this.readyState = 1;
    this.dispatchEvent(new Event('open'));
  }
  /** The browser gives up (`2`) or tries again by itself (`0`) */
  breaks(readyState: 0 | 2) {
    this.readyState = readyState;
    this.dispatchEvent(new Event('error'));
  }
  close() {
    this.readyState = 2;
  }
}

/** What the server answers when the page asks */
let answers: (number | 'offline')[] = [];
const asked = vi.fn();
vi.mock('../../api/request', () => ({
  apiFetch: async (url: string, init: RequestInit) => {
    asked(url);
    const answer = answers.length > 1 ? answers.shift() : answers[0];
    if (answer === 'offline' || answer === undefined) throw new TypeError('offline');
    signals.push(init.signal);
    return new Response(null, { status: answer });
  },
}));
let signals: (AbortSignal | null | undefined)[] = [];

const { retryDelay, subscribeRealtime } = await import('../client');
const last = () => FakeSource.all[FakeSource.all.length - 1];
const listener = () => ({ tables: ['campaigns'] as const, onChange: vi.fn(), onOpen: vi.fn() });
let stop: () => void = () => undefined;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout, clearTimeout }));
  vi.stubGlobal('EventSource', FakeSource);
  FakeSource.all = [];
  answers = [200];
  signals = [];
  asked.mockClear();
});
afterEach(() => {
  stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a live stream the browser gave up on', () => {
  it('comes back, and everyone who listens loads once', async () => {
    const one = listener();
    stop = subscribeRealtime('c', one);
    last().opens();
    last().breaks(2);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(FakeSource.all).toHaveLength(2);
    // The stream that was only asked for is given back
    expect(signals.every((signal) => signal?.aborted)).toBe(true);
    last().opens();
    expect(one.onChange.mock.calls).toEqual([[null]]);
    last().dispatchEvent(Object.assign(new Event('change'), { data: JSON.stringify({ table: 'campaigns', op: 'UPDATE', campaign: null }) }));
    expect(one.onChange).toHaveBeenCalledTimes(2);
  });

  it('counts as a gap also when it was never open', async () => {
    const one = listener();
    stop = subscribeRealtime('c', one);
    last().breaks(2);
    await vi.advanceTimersByTimeAsync(5_000);
    last().opens();
    expect([one.onChange.mock.calls.length, one.onOpen.mock.calls.length]).toEqual([1, 0]);
  });

  it('is asked for less and less often while the server is away', async () => {
    answers = ['offline', 502, 503, 503];
    stop = subscribeRealtime('c', listener());
    last().breaks(2);
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(FakeSource.all).toHaveLength(1);
    expect(asked.mock.calls.length).toBeGreaterThan(10);
    expect(asked.mock.calls.length).toBeLessThan(35);
    answers = [200];
    await vi.advanceTimersByTimeAsync(300_000);
    expect(FakeSource.all).toHaveLength(2);
  });

  it.each([401, 403, 404])('stays closed after %i; a new subscription tries again', async (status) => {
    answers = [status];
    stop = subscribeRealtime('c', listener());
    last().breaks(2);
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect([asked.mock.calls.length, FakeSource.all.length]).toEqual([1, 1]);
    const again = subscribeRealtime('c', listener());
    expect(FakeSource.all).toHaveLength(2);
    again();
  });

  it('is not asked for when nobody listens any more, or the browser tries itself', async () => {
    const leave = subscribeRealtime('c', listener());
    last().opens();
    last().breaks(0);
    await vi.advanceTimersByTimeAsync(60_000);
    last().breaks(2);
    leave();
    await vi.advanceTimersByTimeAsync(600_000);
    expect([asked.mock.calls.length, FakeSource.all.length]).toEqual([0, 1]);
  });

  it('waits 5 seconds at first and 5 minutes at most', () => {
    expect([0, 1, 2, 40].map((tries) => retryDelay(tries, () => 1))).toEqual([5_000, 10_000, 20_000, 300_000]);
    expect(retryDelay(0, () => 0)).toBe(2_500);
  });
});
