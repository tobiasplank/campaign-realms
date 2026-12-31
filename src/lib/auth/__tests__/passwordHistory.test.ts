import { describe, expect, it, vi } from 'vitest';
import { matchesDigest, noteFirst, noteUsed, passwordDigest, wasUsed } from '../passwordHistory';

type Service = Parameters<typeof wasUsed>[0];

/** The table and its function in short; the real ones are checked by scripts/db-roles.sql */
function fakeService(digests: string[], fail = false) {
  const notes: Record<string, unknown>[] = [];
  const answer = { data: digests.map((digest) => ({ digest })), count: digests.length, error: fail ? { code: '57014' } : null };
  const query = { select: () => query, eq: () => query, order: () => query, limit: () => query, then: (resolve: (value: unknown) => void) => resolve(answer) };
  return { notes, service: { from: () => query, rpc: async (_name: string, args: Record<string, unknown>) => (notes.push(args), { error: null }) } as unknown as Service };
}

describe('the last five passwords', () => {
  it('knows a password by its digest and never by its text', async () => {
    const digest = await passwordDigest('vR7#mq2Zt!wK');
    expect(digest).toMatch(/^scrypt:[0-9]{2}:[A-Za-z0-9+/]{22}==:[A-Za-z0-9+/]{43}=$/);
    expect(await passwordDigest('vR7#mq2Zt!wK')).not.toBe(digest);
    expect(await matchesDigest('vR7#mq2Zt!wK', digest)).toBe(true);
    expect(await matchesDigest('vR7#mq2Zt!wk', digest)).toBe(false);
    expect(await matchesDigest('vR7#mq2Zt!wK', digest.replace('scrypt:15', 'scrypt:30'))).toBe(false);
    expect(await matchesDigest('', 'nothing')).toBe(false);
  });

  it('looks through all of them, and says when it can not', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const digests = [await passwordDigest('one'), await passwordDigest('two')];
    expect(await wasUsed(fakeService(digests).service, 'me', 'two')).toBe(true);
    expect(await wasUsed(fakeService(digests).service, 'me', 'three')).toBe(false);
    expect(await wasUsed(fakeService(digests, true).service, 'me', 'two')).toBeUndefined();
    vi.restoreAllMocks();
  });

  it('enters the first one only into an empty list', async () => {
    const empty = fakeService([]);
    await noteFirst(empty.service, 'me', 'one');
    expect(empty.notes).toMatchObject([{ p_user_id: 'me', p_first: true }]);
    const begun = fakeService([await passwordDigest('one')]);
    await noteFirst(begun.service, 'me', 'one');
    expect(begun.notes).toEqual([]);
    await noteUsed(begun.service, 'me', 'two');
    expect(begun.notes).toMatchObject([{ p_first: false }]);
    expect(JSON.stringify(begun.notes)).not.toContain('two');
  });
});
