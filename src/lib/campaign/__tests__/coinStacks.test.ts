import { describe, expect, it } from 'vitest';
import { stackDiscs } from '../coinStacks';

describe('discs of a coin stack', () => {
  it('grow with the amount and stop at fourteen', () => {
    expect([0, 1, 7, 42, 128, 100000].map((count) => stackDiscs(count, count).discs)).toEqual([0, 2, 3, 7, 11, 14]);
  });

  it('stay low beside a stack that changes', () => {
    expect(stackDiscs(5000, 5000, true)).toEqual({ discs: 6, from: 6 });
    expect(stackDiscs(14, 14, true)).toEqual({ discs: 4, from: 4 });
  });

  it('put what comes on top and keep the place of what goes', () => {
    expect(stackDiscs(178, 128)).toEqual({ discs: 13, from: 11 });
    expect(stackDiscs(67, 128)).toEqual({ discs: 11, from: 8 });
    expect(stackDiscs(0, 61)).toEqual({ discs: 8, from: 0 });
    expect(stackDiscs(50, 0)).toEqual({ discs: 7, from: 0 });
  });

  it('always show a change on at least one disc and leave one where coins stay', () => {
    expect(stackDiscs(5001, 5000)).toEqual({ discs: 14, from: 13 });
    expect(stackDiscs(1, 2)).toEqual({ discs: 2, from: 1 });
    expect(stackDiscs(-3, 2)).toEqual({ discs: 2, from: 0 });
    expect(stackDiscs(-3, 0)).toEqual({ discs: 0, from: 0 });
  });

  it('stand for the change alone when nobody knows what was there', () => {
    expect(stackDiscs(50, null)).toEqual({ discs: 7, from: 0 });
    expect(stackDiscs(-50, null)).toEqual({ discs: 7, from: 0 });
  });
});
