import { describe, expect, it } from 'vitest';
import { ContentRequestError } from '../client';
import { saveWithRetry } from '../library';

describe('saveWithRetry', () => {
  it('waits and tries once more after the per-row rate limit', async () => {
    const waits: number[] = [];
    let calls = 0;
    const result = await saveWithRetry(
      async () => {
        calls += 1;
        if (calls === 1) throw new ContentRequestError(429, 'rate limited');
        return 'saved';
      },
      async (ms) => {
        waits.push(ms);
      },
    );
    expect(result).toBe('saved');
    expect(calls).toBe(2);
    expect(waits).toEqual([1100]);
  });

  it('passes other errors through and gives up after the last wait', async () => {
    const waits: number[] = [];
    const record = async (ms: number) => {
      waits.push(ms);
    };
    let calls = 0;
    await expect(saveWithRetry(async () => Promise.reject(new ContentRequestError(409, 'conflict')), record)).rejects.toMatchObject({ status: 409 });
    expect(waits).toEqual([]);
    await expect(
      saveWithRetry(async () => {
        calls += 1;
        return Promise.reject(new ContentRequestError(429, 'again'));
      }, record),
    ).rejects.toMatchObject({ status: 429 });
    expect(calls).toBe(5);
    expect(waits).toEqual([1100, 5000, 20_000, 40_000]);
  });
});
