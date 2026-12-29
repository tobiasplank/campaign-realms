/** Callers of the change signals that load at once hear what changed until the stream was open */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RealtimeListener } from '../client';
import { useRealtime } from '../useRealtime';

const page = await vi.hoisted(async () => (await import('../../../components/play/__tests__/fakeReact')).fakePage());
const stream = vi.hoisted(() => ({ open: false, listener: null as RealtimeListener | null }));

vi.mock('react', async (original) => ({ ...(await original<object>()), ...page.hooks }));
vi.mock('../client', () => ({
  subscribeRealtime: (_campaign: string | null, listener: RealtimeListener) => {
    stream.listener = listener;
    if (stream.open) listener.onOpen?.();
    return () => undefined;
  },
}));

const heard = vi.fn();
const show = (catchUp?: boolean | 'always') => page.render(() => useRealtime('c', ['character_play_requests'], heard, { throttleMs: 300, ...(catchUp === undefined ? {} : { catchUp }) }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', { setTimeout, clearTimeout });
  heard.mockClear();
  stream.open = false;
});
afterEach(() => {
  page.reset();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('useRealtime', () => {
  it('calls once when the stream opens after subscribing, for callers that ask for it', () => {
    show(true);
    stream.listener?.onOpen?.();
    vi.advanceTimersByTime(1000);
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('also calls when the stream was open already, for callers that start from the page', () => {
    stream.open = true;
    show('always');
    vi.advanceTimersByTime(1000);
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('stays quiet when the stream was open already, and for everyone else', () => {
    stream.open = true;
    show(true);
    vi.advanceTimersByTime(1000);
    page.reset();
    stream.open = false;
    show();
    stream.listener?.onOpen?.();
    vi.advanceTimersByTime(1000);
    expect(heard).not.toHaveBeenCalled();
  });
});
