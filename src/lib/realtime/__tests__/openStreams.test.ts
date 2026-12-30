import { describe, expect, it, vi } from 'vitest';
import { closeStreamsOf, closeStreamsWith, lastOn, signInMark, trackStream } from '../openStreams';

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
    const leave = [trackStream('a', vi.fn(), 'signals', { campaignId: 'c' }), trackStream('a', vi.fn(), 'signals', { campaignId: 'c' }), trackStream('b', vi.fn(), 'signals', { campaignId: 'other' }), trackStream('d', vi.fn())];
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

  it('closes only what was opened with the very same token', () => {
    const [tab, live, device, unknown, other] = [vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn()];
    // As a real stream does, the first one forgets itself while it closes
    const forgetTab: () => void = trackStream('a', () => (tab(), forgetTab()), 'signals', { signIn: signInMark('one') });
    const forget = [forgetTab, trackStream('a', live, 'live', { signIn: signInMark('one') }), trackStream('a', device, 'signals', { signIn: signInMark('two') }), trackStream('a', unknown), trackStream('b', other, 'signals', { signIn: signInMark('three') })];
    expect(closeStreamsWith('one')).toBe(2);
    expect([tab, live, device, unknown, other].map((close) => close.mock.calls.length)).toEqual([1, 1, 0, 0, 0]);
    expect(closeStreamsWith('')).toBe(0);
    expect(signInMark('one')).not.toContain('one');
    forget.forEach((stop) => stop());
  });
});
