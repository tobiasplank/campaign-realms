import { describe, expect, it, vi } from 'vitest';
import { closeStreamsOf, lastOn, trackStream } from '../openStreams';

describe('open streams', () => {
  it('closes every stream of one account and no other', () => {
    const [first, second, other] = [vi.fn(), vi.fn(), vi.fn()];
    trackStream('a', first);
    trackStream('a', second);
    const forgetOther = trackStream('b', other);
    expect(closeStreamsOf('a')).toBe(2);
    expect(first).toHaveBeenCalledOnce();
    expect(second).toHaveBeenCalledOnce();
    expect(other).not.toHaveBeenCalled();
    expect(closeStreamsOf('a')).toBe(0);
    forgetOther();
  });

  it('knows who has a page of a campaign open', () => {
    const leave = [trackStream('a', vi.fn(), 'signals', 'c'), trackStream('a', vi.fn(), 'signals', 'c'), trackStream('b', vi.fn(), 'signals', 'other'), trackStream('d', vi.fn())];
    expect([...lastOn('c').keys()]).toEqual(['a']);
    leave[0]();
    expect(Date.now() - lastOn('c').get('a')!).toBeLessThan(1000);
    vi.useFakeTimers();
    const end = Date.now();
    leave.forEach((stop) => stop());
    vi.advanceTimersByTime(600_000);
    expect([...lastOn('c')]).toEqual([['a', end]]);
    vi.useRealTimers();
  });

  it('forgets streams that ended by themselves, also while closing', () => {
    const close = vi.fn();
    const forget = trackStream('a', close);
    forget();
    expect(closeStreamsOf('a')).toBe(0);
    const forgetSelf: () => void = trackStream('a', () => forgetSelf());
    trackStream('a', close);
    expect(closeStreamsOf('a')).toBe(2);
    expect(close).toHaveBeenCalledOnce();
  });
});
