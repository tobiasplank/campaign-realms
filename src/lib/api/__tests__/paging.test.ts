import { describe, expect, it, vi } from 'vitest';
import { allPages, idChunks, PAGE_ROWS } from '../paging';

describe('allPages', () => {
  it('reads past the row cap of one request', async () => {
    const all = Array.from({ length: PAGE_ROWS * 2 + 5 }, (_, index) => index);
    const page = vi.fn(async (from: number, to: number) => ({ data: all.slice(from, to + 1), error: null }));
    expect(await allPages('test', page)).toEqual(all);
    expect(page).toHaveBeenCalledTimes(3);
  });

  it('asks once more after a page that is exactly full', async () => {
    const all = Array.from({ length: PAGE_ROWS }, (_, index) => index);
    const page = vi.fn(async (from: number, to: number) => ({ data: all.slice(from, to + 1), error: null }));
    expect(await allPages('test', page)).toHaveLength(PAGE_ROWS);
    expect(page).toHaveBeenCalledTimes(2);
  });

  it('fails as a whole when a page fails', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await allPages('test', async () => ({ data: null, error: { code: '414', message: 'URI too long' } }))).toBeNull();
    log.mockRestore();
  });
});

describe('idChunks', () => {
  it('keeps every id in order and no part over the size', () => {
    const ids = Array.from({ length: 212 }, (_, index) => `id-${index}`);
    const chunks = idChunks(ids);
    expect(chunks.flat()).toEqual(ids);
    expect(Math.max(...chunks.map((chunk) => chunk.length))).toBe(50);
    expect(idChunks([])).toEqual([]);
  });
});
