/** The live stream comes back after the browser gave up on it, and stays away from people who may not listen */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

class FakeSource extends EventTarget {
  static readonly CLOSED = 2;
  static readonly OPEN = 1;
  static readonly CONNECTING = 0;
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
  says(event: string) {
    this.dispatchEvent(Object.assign(new Event(event), { data: '{}' }));
  }
  close() {
    this.readyState = 2;
  }
}

/** What the server answers when the page asks */
let answers: (number | 'offline' | 'no member')[] = [];
const asked = vi.fn();
vi.mock('../../api/request', () => ({
  apiFetch: async (url: string, init: RequestInit) => {
    asked(url);
    const answer = answers.length > 1 ? answers.shift() : answers[0];
    if (answer === 'offline' || answer === undefined) throw new TypeError('offline');
    signals.push(init.signal);
    return answer === 'no member' ? new Response(null, { status: 403, headers: { 'X-Realm-No-Member': '1' } }) : new Response(null, { status: answer });
  },
}));
let signals: (AbortSignal | null | undefined)[] = [];

const { loadNow, retryDelay, serverAnswered, STALE_EVENT } = await import('../../api/loadAgain');
const { subscribeRealtime } = await import('../client');
const { watchAccess } = await import('../watchAccess');
const { givingUpAccess } = await import('../access');
const last = () => FakeSource.all[FakeSource.all.length - 1];
const listener = () => ({ tables: ['campaigns'] as const, onChange: vi.fn(), onOpen: vi.fn() });
let stop: () => void = () => undefined;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout, clearTimeout }));
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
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
    while (FakeSource.all.length === 1) await vi.advanceTimersByTimeAsync(1_000);
    last().opens();
    await vi.advanceTimersByTimeAsync(300_000);
    expect(FakeSource.all).toHaveLength(2);
  });

  it.each([401, 403, 404])('is asked for only now and then after %i, and those who listen hear again', async (status) => {
    answers = [status];
    const one = listener();
    stop = subscribeRealtime('c', one);
    last().opens();
    last().says('beat');
    last().breaks(2);
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect([asked.mock.calls.length, FakeSource.all.length]).toEqual([12, 1]);
    answers = [200];
    await vi.advanceTimersByTimeAsync(300_000);
    last().opens();
    expect(one.onChange.mock.calls).toEqual([[null]]);
  });

  it('is not asked for when nobody listens any more; while the browser tries itself only once, for whether there is a connection', async () => {
    const leave = subscribeRealtime('c', listener());
    last().opens();
    last().breaks(0);
    await vi.advanceTimersByTimeAsync(60_000);
    last().breaks(2);
    leave();
    await vi.advanceTimersByTimeAsync(600_000);
    expect([asked.mock.calls.length, FakeSource.all.length]).toEqual([1, 1]);
  });

  it('is what tells that nothing reaches the server, and is tried at once when the reader wants it', async () => {
    const said: unknown[] = [];
    window.addEventListener(STALE_EVENT, (event) => said.push(event instanceof CustomEvent && event.detail));
    answers = ['offline'];
    vi.setSystemTime(1_000_000);
    const one = listener();
    stop = subscribeRealtime('c', one);
    last().opens();
    last().says('beat');
    await vi.advanceTimersByTimeAsync(15_000);
    last().breaks(0);
    // The mock stands in for request.ts, which says it
    serverAnswered(false);
    await vi.advanceTimersByTimeAsync(31_000);
    expect(said).toEqual([{ stale: true, offline: true, since: 1_000_000 }]);
    expect(FakeSource.all).toHaveLength(1);
    expect(loadNow()).toBe(true);
    expect([FakeSource.all.length, one.onChange.mock.calls.length]).toEqual([2, 1]);
    last().opens();
    expect(said.at(-1)).toEqual({ stale: false, offline: false, since: 0 });
  });

  it('waits 5 seconds at first and 5 minutes at most', () => {
    expect([0, 1, 2, 40].map((tries) => retryDelay(tries, () => 1))).toEqual([5_000, 10_000, 20_000, 300_000]);
    expect(retryDelay(0, () => 0)).toBe(2_500);
  });
});

describe('a live stream that died without a word', () => {
  it('is replaced when the beats stay out, and everyone loads what they missed', async () => {
    const one = listener();
    stop = subscribeRealtime('c', one);
    const first = last();
    first.opens();
    for (let beats = 0; beats < 10; beats++) {
      first.says('beat');
      await vi.advanceTimersByTimeAsync(25_000);
    }
    expect(FakeSource.all).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(70_000);
    expect([FakeSource.all.length, first.readyState]).toEqual([2, 2]);
    last().opens();
    expect(one.onChange.mock.calls).toEqual([[null]]);
    // Nothing is known about the new one until it beats
    await vi.advanceTimersByTimeAsync(600_000);
    expect(FakeSource.all).toHaveLength(2);
  });

  it('is replaced as soon as the device loses its network, and the page says so half a minute later', async () => {
    const said: unknown[] = [];
    window.addEventListener(STALE_EVENT, (event) => said.push(event instanceof CustomEvent && event.detail));
    vi.setSystemTime(1_000_000);
    stop = subscribeRealtime('c', listener());
    last().opens();
    last().says('beat');
    await vi.advanceTimersByTimeAsync(10_000);
    window.dispatchEvent(new Event('offline'));
    expect(FakeSource.all).toHaveLength(2);
    last().breaks(0);
    serverAnswered(false);
    await vi.advanceTimersByTimeAsync(31_000);
    expect(said).toEqual([{ stale: true, offline: true, since: 1_000_000 }]);
  });

  it('is replaced when it gets no answer at all, as over a connection that is dead', async () => {
    stop = subscribeRealtime('c', listener());
    await vi.advanceTimersByTimeAsync(60_000);
    expect(FakeSource.all).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(40_000);
    expect(FakeSource.all).toHaveLength(2);
  });

  it('is replaced at once when the page comes back after a long sleep, not after a short look elsewhere', async () => {
    stop = subscribeRealtime('c', listener());
    last().opens();
    last().says('beat');
    vi.setSystemTime(Date.now() + 40_000);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(FakeSource.all).toHaveLength(1);
    vi.setSystemTime(Date.now() + 3_600_000);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(FakeSource.all).toHaveLength(2);
  });

  it('is replaced when the device is online again, and a page in front does not wait for its next try', async () => {
    answers = [503];
    stop = subscribeRealtime('c', listener());
    last().opens();
    window.dispatchEvent(new Event('online'));
    expect(FakeSource.all).toHaveLength(2);
    last().breaks(2);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(FakeSource.all).toHaveLength(2);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(FakeSource.all).toHaveLength(3);
    asked.mockClear();
    last().opens();
    await vi.advanceTimersByTimeAsync(600_000);
    expect([asked.mock.calls.length, FakeSource.all.length]).toEqual([0, 3]);
  });

  it('is given up when the reader leaves the page, and opened again when the browser shows the kept page', async () => {
    const [one, two] = [listener(), listener()];
    const stops = [subscribeRealtime('c', one), subscribeRealtime(null, two)];
    stop = () => stops.forEach((end) => end());
    // Shown for the first time: the streams are on their way already
    window.dispatchEvent(new Event('pageshow'));
    expect(FakeSource.all).toHaveLength(2);
    FakeSource.all.forEach((source) => source.opens());
    window.dispatchEvent(new Event('pagehide'));
    expect(FakeSource.all.map(({ readyState }) => readyState)).toEqual([2, 2]);
    // Nothing opens one while the page is away
    window.dispatchEvent(new Event('online'));
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(600_000);
    expect([FakeSource.all.length, asked.mock.calls.length]).toEqual([2, 0]);
    window.dispatchEvent(new Event('pageshow'));
    expect(FakeSource.all).toHaveLength(4);
    FakeSource.all.slice(2).forEach((source) => source.opens());
    expect([one.onChange.mock.calls, two.onChange.mock.calls]).toEqual([[[null]], [[null]]]);
  });

  it('that waited for its next try does not ask while the page is away', async () => {
    answers = [503];
    stop = subscribeRealtime('c', listener());
    last().breaks(2);
    window.dispatchEvent(new Event('pagehide'));
    await vi.advanceTimersByTimeAsync(600_000);
    expect(asked).not.toHaveBeenCalled();
    window.dispatchEvent(new Event('pageshow'));
    expect(FakeSource.all).toHaveLength(2);
  });

  it('leaves nothing behind when nobody listens any more', async () => {
    subscribeRealtime('c', listener())();
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(600_000);
    expect(FakeSource.all).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('loads everything when the server lost signals', () => {
    const one = listener();
    stop = subscribeRealtime('c', one);
    last().opens();
    last().says('resync');
    expect(one.onChange.mock.calls).toEqual([[null]]);
  });
});

describe('a page whose reader may not read it any more', () => {
  const says = (event: string, data: unknown) => last().dispatchEvent(Object.assign(new Event(event), { data: JSON.stringify(data) }));
  const watch = (role: 'owner' | 'dm' | 'player') => {
    const lost = vi.fn();
    stop = watchAccess('c', role, lost);
    last().opens();
    return lost;
  };

  it('hears it once when the membership ends, also with nothing else on the page', () => {
    const lost = watch('player');
    expect(last().url).toBe('/api/events?campaign=c');
    says('revoked', { campaign: 'c' });
    says('revoked', { campaign: 'c' });
    expect(lost.mock.calls).toEqual([['revoked']]);
  });

  it('hears it after a gap in which it happened', async () => {
    answers = ['no member'];
    const lost = watch('dm');
    last().breaks(2);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(lost.mock.calls).toEqual([['revoked']]);
  });

  it('stays when the server refuses for another reason or is away', async () => {
    answers = [503, 401];
    const lost = watch('dm');
    last().breaks(2);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(lost).not.toHaveBeenCalled();
  });

  it('hears that the DM role is gone, and nothing about roles that take nothing away', () => {
    const lost = watch('owner');
    for (const role of ['owner', 'dm', 'chief', null]) says('role', { role });
    says('role', { role: 'player', more: 1 });
    expect(lost).not.toHaveBeenCalled();
    says('role', { role: 'guest' });
    expect(lost.mock.calls).toEqual([['role']]);
    stop();

    const player = watch('player');
    for (const role of ['dm', 'player', 'guest']) says('role', { role });
    expect(player).not.toHaveBeenCalled();
  });

  it('leaves the word to the page that gave the access up itself, unless that failed', async () => {
    const lost = watch('dm');
    await expect(givingUpAccess(() => Promise.reject(new Error('refused')))).rejects.toThrow();
    await givingUpAccess(async () => says('revoked', { campaign: 'c' }));
    expect(lost).not.toHaveBeenCalled();
    await givingUpAccess(() => Promise.reject(new Error('refused'))).catch(() => undefined);
    says('revoked', { campaign: 'c' });
    expect(lost).toHaveBeenCalledTimes(1);
  });
});
