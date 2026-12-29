import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Status = 'SUBSCRIBED' | 'CHANNEL_ERROR' | 'TIMED_OUT' | 'CLOSED';
/** The channels the server opened, each with what Realtime says to it */
let channels: { name: string; says: (status: Status) => void; sends: (payload: unknown) => void }[] = [];
const removed = vi.fn();
vi.mock('../../supabase', () => ({
  createSupabaseServiceClient: () => ({
    channel: (name: string) => {
      const opened = { name, says: (_: Status) => undefined as void, sends: (_: unknown) => undefined as void };
      channels.push(opened);
      const channel = {
        on: (_type: string, _filter: unknown, heard: (message: { payload: unknown }) => void) => {
          opened.sends = (payload) => heard({ payload });
          return channel;
        },
        subscribe: (callback: (status: Status) => void) => {
          opened.says = callback;
          return channel;
        },
      };
      return channel;
    },
    removeChannel: removed,
  }),
}));

const { DEAF_MS, holdTopics, listen, listenLive, sendLive } = await import('../hub');

const TOPIC = 'planning:01a240e4-26d7-79b3-b850-bfdd13a7bc1d';
const packet = { type: 'hello', from: '5feeb93f-0f87-483b-b26f-67fa5a0112d1' };

describe('live packets', () => {
  it('reach everyone on the topic at once, without a service in between', () => {
    const [first, second, elsewhere] = [vi.fn(), vi.fn(), vi.fn()];
    const stops = [listenLive(TOPIC, first), listenLive(TOPIC, second), listenLive('planning:other', elsewhere)];
    sendLive(TOPIC, packet);
    expect(first).toHaveBeenCalledExactlyOnceWith(packet);
    expect(second).toHaveBeenCalledExactlyOnceWith(packet);
    expect(elsewhere).not.toHaveBeenCalled();
    stops.forEach((stop) => stop());
  });

  it('no longer reach who left, also after somebody new came', () => {
    const [gone, here] = [vi.fn(), vi.fn()];
    const leave = listenLive(TOPIC, gone);
    leave();
    const stop = listenLive(TOPIC, here);
    leave();
    sendLive(TOPIC, packet);
    expect(gone).not.toHaveBeenCalled();
    expect(here).toHaveBeenCalledOnce();
    stop();
    sendLive(TOPIC, packet);
    expect(here).toHaveBeenCalledOnce();
  });

  it('reach the others when one leaves or fails on the way', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const last = vi.fn();
    const leave = listenLive(TOPIC, () => leave());
    const failing = listenLive(TOPIC, () => {
      throw new Error('secret');
    });
    const stop = listenLive(TOPIC, last);
    sendLive(TOPIC, packet);
    expect(last).toHaveBeenCalledOnce();
    expect(log).toHaveBeenCalledWith('[realtime] Listener failed:', 'Error');
    failing();
    stop();
    log.mockRestore();
  });
});

describe('change signals while the connection to Realtime breaks', () => {
  const NAME = 'campaign:01a240e4-26d7-79b3-b850-bfdd13a7bc1d';
  const signal = { table: 'campaigns', op: 'UPDATE', campaign: null };
  let stops: (() => void)[] = [];
  const hear = () => {
    const [heard, gap] = [vi.fn(), vi.fn()];
    stops.push(listen(NAME, heard, gap));
    return { heard, gap };
  };
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    channels = [];
    removed.mockClear();
  });
  afterEach(() => {
    stops.forEach((stop) => stop());
    stops = [];
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('a stream that waited for its topics missed nothing', async () => {
    const holding = holdTopics([NAME]);
    channels[0].says('SUBSCRIBED');
    const letGo = await holding;
    const { heard, gap } = hear();
    letGo();
    channels[0].sends(signal);
    expect([heard.mock.calls.length, gap.mock.calls.length, channels.length, removed.mock.calls.length]).toEqual([1, 0, 1, 0]);
  });

  it('a stream opens also when Realtime does not answer, and hears of the gap later', async () => {
    const holding = holdTopics([NAME]);
    await vi.advanceTimersByTimeAsync(2_000);
    const letGo = await holding;
    const { gap } = hear();
    letGo();
    expect(gap).not.toHaveBeenCalled();
    channels[0].says('SUBSCRIBED');
    expect(gap).toHaveBeenCalledOnce();
  });

  it.each(['CHANNEL_ERROR', 'TIMED_OUT'] as const)('everyone hears of a gap after %s: now and then during it, and once when it is over', (status) => {
    const [one, two] = [hear(), hear()];
    channels[0].says('SUBSCRIBED');
    one.gap.mockClear();
    two.gap.mockClear();
    channels[0].says(status);
    channels[0].says(status);
    expect(one.gap).not.toHaveBeenCalled();
    vi.advanceTimersByTime(DEAF_MS);
    expect(one.gap).toHaveBeenCalledTimes(1);
    channels[0].says('SUBSCRIBED');
    vi.advanceTimersByTime(10 * DEAF_MS);
    expect([one.gap.mock.calls, two.gap.mock.calls, channels.length]).toEqual([[[false], [true]], [[false], [true]], 1]);
  });

  it('a long gap is told less and less often', () => {
    const { gap } = hear();
    channels[0].says('CHANNEL_ERROR');
    vi.advanceTimersByTime(3_600_000);
    expect(gap.mock.calls.length).toBeGreaterThan(25);
    expect(gap.mock.calls.length).toBeLessThan(35);
  });

  it('a channel that Realtime closed is opened again', () => {
    const { heard, gap } = hear();
    channels[0].says('SUBSCRIBED');
    gap.mockClear();
    channels[0].says('CLOSED');
    vi.advanceTimersByTime(5_000);
    expect(channels.map(({ name }) => name)).toEqual([NAME, NAME]);
    channels[1].says('SUBSCRIBED');
    channels[1].sends(signal);
    expect([gap.mock.calls.length, heard.mock.calls.length]).toEqual([1, 1]);
  });

  it('a topic everybody left stays closed', () => {
    const stop = listen(NAME, vi.fn(), vi.fn());
    channels[0].says('CHANNEL_ERROR');
    stop();
    stop();
    channels[0].says('CLOSED');
    vi.advanceTimersByTime(DEAF_MS);
    expect([channels.length, removed.mock.calls.length]).toEqual([1, 1]);
  });
});
