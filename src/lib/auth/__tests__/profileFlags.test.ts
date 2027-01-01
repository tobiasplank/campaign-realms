import { afterEach, describe, expect, it, vi } from 'vitest';
import { readProfileFlags, updateProfileAsServer } from '../profileFlags';

type Result = { data?: unknown; error: { code: string } | null };

/** Minimal stand-in for the service client: records the calls, returns `result` */
function fakeClient(result: Result) {
  const calls: { table?: string; select?: string; update?: Record<string, unknown>; eq?: [string, string] } = {};
  const chain = {
    select(columns: string) {
      calls.select = columns;
      return chain;
    },
    update(values: Record<string, unknown>) {
      calls.update = values;
      return chain;
    },
    eq(column: string, value: string) {
      calls.eq = [column, value];
      return calls.update ? Promise.resolve(result) : chain;
    },
    maybeSingle() {
      return Promise.resolve(result);
    },
  };
  const client = {
    from(table: string) {
      calls.table = table;
      return chain;
    },
  };
  return { client: client as never, calls };
}

afterEach(() => vi.restoreAllMocks());

describe('readProfileFlags', () => {
  it('grants nothing without a service client', async () => {
    expect(await readProfileFlags(null, 'u1')).toBeNull();
  });

  it('reads the flags of the given user', async () => {
    const { client, calls } = fakeClient({ data: { is_admin: true, is_banned: false, mfa_enabled: true, closing_since: null, closing_begun_at: null, closing_kept_told: true }, error: null });
    expect(await readProfileFlags(client, 'u1')).toEqual({ isAdmin: true, isBanned: false, mfaEnabled: true, mayBeKept: false });
    expect(calls.table).toBe('profiles');
    expect(calls.eq).toEqual(['id', 'u1']);
  });

  it.each([
    ['its deletion was asked for', { closing_since: 'now', closing_begun_at: null, closing_kept_told: true }, true],
    ['it stays and nobody said so yet', { closing_since: null, closing_begun_at: null, closing_kept_told: false }, true],
    ['the deletion has begun', { closing_since: 'then', closing_begun_at: 'now', closing_kept_told: true }, false],
  ])('knows when %s', async (_what, closing, mayBeKept) => {
    const { client } = fakeClient({ data: { is_admin: false, is_banned: false, mfa_enabled: false, ...closing }, error: null });
    expect(await readProfileFlags(client, 'u1')).toMatchObject({ mayBeKept });
  });

  it('treats null and non-boolean values as false', async () => {
    const { client } = fakeClient({ data: { is_admin: null, is_banned: 'true', mfa_enabled: 1, closing_since: null, closing_begun_at: null }, error: null });
    expect(await readProfileFlags(client, 'u1')).toEqual({ isAdmin: false, isBanned: false, mfaEnabled: false, mayBeKept: false });
  });

  it('returns null without a profile', async () => {
    const { client } = fakeClient({ data: null, error: null });
    expect(await readProfileFlags(client, 'u1')).toBeNull();
  });

  it('returns null and logs only the code when the read fails', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { client } = fakeClient({ data: null, error: { code: '42501' } });
    expect(await readProfileFlags(client, 'u1')).toBeNull();
    expect(log).toHaveBeenCalledWith('[auth] Reading profile flags failed:', '42501');
  });
});

describe('updateProfileAsServer', () => {
  it('refuses without a service client', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await updateProfileAsServer(null, 'u1', { mfa_enabled: true })).toBe(false);
  });

  it('writes the columns and the update time for the given user', async () => {
    const { client, calls } = fakeClient({ error: null });
    expect(await updateProfileAsServer(client, 'u1', { mfa_enabled: false })).toBe(true);
    expect(calls.update).toMatchObject({ mfa_enabled: false });
    expect(typeof calls.update?.updated_at).toBe('string');
    expect(calls.eq).toEqual(['id', 'u1']);
  });

  it('reports a failed write', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { client } = fakeClient({ error: { code: '23514' } });
    expect(await updateProfileAsServer(client, 'u1', { key_version: 1 })).toBe(false);
  });
});
