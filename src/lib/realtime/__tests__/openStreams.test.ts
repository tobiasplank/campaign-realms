import { describe, expect, it, vi } from 'vitest';
import { closeStreamsOf, trackStream } from '../openStreams';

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
