import { afterEach, describe, expect, it, vi } from 'vitest';
import { ContentRequestError } from '../client';
import { deleteLibraryContent, saveWithRetry } from '../library';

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

describe('deleteLibraryContent', () => {
  afterEach(() => vi.unstubAllGlobals());
  const remove = async (refused: boolean) => {
    const steps: string[] = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const row = url.split('/').pop()!;
      steps.push(`${init?.method} ${row}`);
      return row === 'deletable' && refused ? Response.json({ success: false, error: 'Kept for 14 days' }, { status: 403 }) : Response.json({ success: true });
    });
    const outcome = await deleteLibraryContent('c', ['gm-part', 'entry'], async () => void steps.push('forget'), (id) => steps.push(`gone ${id}`)).catch((err: unknown) => err);
    return { steps, outcome };
  };

  it('asks for every row before the manifest forgets them', async () => {
    expect((await remove(false)).steps).toEqual(['POST deletable', 'forget', 'DELETE gm-part', 'gone gm-part', 'DELETE entry', 'gone entry']);
  });

  it('leaves everything as it is while the campaign is protected', async () => {
    const { steps, outcome } = await remove(true);
    expect(steps).toEqual(['POST deletable']);
    expect(outcome).toMatchObject({ status: 403, message: 'Kept for 14 days' });
  });
});
