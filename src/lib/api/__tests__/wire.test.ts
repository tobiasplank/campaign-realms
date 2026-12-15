// Wire parsers for API responses (audit fix plan WP-21, F-A5-11)
import { describe, expect, it, vi } from 'vitest';
import { arr, bool, int, looseObject, nullable, num, obj, oneOf, parseWire, record, str } from '../wire';
import { fetchWire } from '../client';

const entry = obj({ id: str, count: int }, { note: nullable(str) });

describe('wire parsers', () => {
  it('accepts the declared shape and optional keys', () => {
    expect(parseWire(entry, { id: 'a', count: 2 })).toEqual({ id: 'a', count: 2 });
    expect(parseWire(entry, { id: 'a', count: 2, note: null })).toEqual({ id: 'a', count: 2, note: null });
  });

  it('rejects wrong types, missing and unknown keys', () => {
    expect(parseWire(entry, { id: 'a', count: 2.5 })).toBeNull();
    expect(parseWire(entry, { id: 'a' })).toBeNull();
    expect(parseWire(entry, { id: 'a', count: 1, extra: true })).toBeNull();
    expect(parseWire(entry, ['a'])).toBeNull();
  });

  it('drops extra keys of loose envelopes', () => {
    const envelope = looseObject({ items: arr(entry), owners: record(str) });
    expect(parseWire(envelope, { success: true, items: [{ id: 'x', count: 0 }], owners: { a: 'b' } })).toEqual({ items: [{ id: 'x', count: 0 }], owners: { a: 'b' } });
    expect(parseWire(envelope, { items: [{ id: 'x' }], owners: {} })).toBeNull();
    expect(parseWire(envelope, { items: [], owners: { a: 1 } })).toBeNull();
  });

  it('checks scalars', () => {
    expect(parseWire(num, Number.NaN)).toBeNull();
    expect(parseWire(bool, 'true')).toBeNull();
    expect(parseWire(oneOf(['a', 'b'] as const), 'c')).toBeNull();
    expect(parseWire(oneOf(['a', 'b'] as const), 'b')).toBe('b');
  });
});

describe('fetchWire', () => {
  const toError = (status: number, message: string | undefined) => new Error(`${status}:${message ?? '-'}`);
  const answer = (status: number, body: unknown) => vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));

  it('returns the parsed body', async () => {
    answer(200, { success: true, id: 'a', count: 1 });
    await expect(fetchWire('/x', undefined, looseObject({ id: str }), toError, { requireSuccess: true })).resolves.toEqual({ id: 'a' });
  });

  it('raises the server text on failure and a plain error on a wrong shape', async () => {
    answer(409, { success: false, error: 'Taken' });
    await expect(fetchWire('/x', undefined, looseObject({ id: str }), toError)).rejects.toThrow('409:Taken');
    answer(200, { success: false });
    await expect(fetchWire('/x', undefined, looseObject({}), toError, { requireSuccess: true })).rejects.toThrow('200:-');
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    answer(200, { id: 3 });
    await expect(fetchWire('/x', undefined, looseObject({ id: str }), toError)).rejects.toThrow('200:-');
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});
