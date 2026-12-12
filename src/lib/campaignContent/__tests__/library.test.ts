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

  it('passes other errors and a second rate limit through', async () => {
    const noWait = async () => undefined;
    await expect(saveWithRetry(async () => Promise.reject(new ContentRequestError(409, 'conflict')), noWait)).rejects.toMatchObject({ status: 409 });
    await expect(saveWithRetry(async () => Promise.reject(new ContentRequestError(429, 'again')), noWait)).rejects.toMatchObject({ status: 429 });
  });
});
