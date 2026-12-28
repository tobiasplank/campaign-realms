import { describe, expect, it } from 'vitest';
import { afterLoad, NOT_LOADED, streamView } from '../streamState';

const failure: PromiseSettledResult<string[]> = { status: 'rejected', reason: new Error('503') };
const success = (value: string[]): PromiseSettledResult<string[]> => ({ status: 'fulfilled', value });

describe('a stream', () => {
  it('keeps its entries when a later load fails, and takes the next ones that come', () => {
    const loaded = afterLoad<string>(NOT_LOADED, success(['a']));
    const kept = afterLoad(loaded, failure);
    expect([kept, streamView(kept)]).toEqual([{ list: ['a'], failed: true }, 'entries']);
    expect(afterLoad(kept, success(['b', 'a']))).toEqual({ list: ['b', 'a'], failed: false });
  });

  it('says that it failed only when there is nothing yet', () => {
    expect(streamView(NOT_LOADED)).toBe('loading');
    expect(streamView(afterLoad<string>(NOT_LOADED, failure))).toBe('failed');
    expect(streamView(afterLoad(afterLoad<string>(NOT_LOADED, failure), success([])))).toBe('entries');
  });
});
