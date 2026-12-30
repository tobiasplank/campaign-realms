/** Answers to a party request count only while it waits: a decline never takes out a member, and the slower DM role hears it (409) */
import type { APIContext } from 'astro';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AlreadyDecidedError } from '../alreadyDecided';
import { acceptPartyRequest } from '../parties';
import { DELETE, PATCH } from '../../../pages/api/campaigns/[id]/parties';

const CAMPAIGN = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const row = vi.hoisted(() => ({ status: null as string | null, busy: false }));

vi.mock('../../supabase', () => {
  const query = () => {
    let write: 'delete' | { status: string } = 'delete';
    let wanted: string | null = null;
    const run = () => {
      if (row.status === null || (wanted !== null && wanted !== row.status)) return [];
      row.status = write === 'delete' ? null : write.status;
      return [{ party_id: 'p', character_id: 'c', status: row.status ?? 'active', created_at: 'now' }];
    };
    const chain = {
      update: (value: { status: string }) => ((write = value), chain),
      delete: () => chain,
      eq: (column: string, value: string) => (column === 'status' && (wanted = value), chain),
      select: () => {
        const error = row.busy ? { code: '40P01' } : null;
        return { maybeSingle: async () => ({ data: error ? null : (run()[0] ?? null), error }), then: (done: (answer: unknown) => void) => done({ data: error ? null : run(), error }) };
      },
    };
    return chain;
  };
  return { createSupabaseServerClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'dm' } } }) }, from: query }) };
});

const send = async (method: 'PATCH' | 'DELETE', extra: Record<string, unknown> = {}) => {
  const request = new Request('https://realm.example/', { method, body: JSON.stringify({ partyId: CAMPAIGN, characterId: CAMPAIGN, ...extra }), headers: { 'Content-Type': 'application/json' } });
  const response = await (method === 'PATCH' ? PATCH : DELETE)({ request, locals: { locale: 'en' }, params: { id: CAMPAIGN } } as unknown as APIContext);
  return [response.status, row.status];
};

beforeEach(() => {
  row.status = 'requested';
  row.busy = false;
});
afterEach(() => vi.unstubAllGlobals());

it('is told apart from a busy database, which is worth another try', async () => {
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) =>
    PATCH({ request: new Request('https://realm.example/', init), locals: { locale: 'en' }, params: { id: CAMPAIGN } } as unknown as APIContext),
  );
  row.busy = true;
  const busy = await acceptPartyRequest(CAMPAIGN, CAMPAIGN, CAMPAIGN).catch((err: unknown) => err);
  expect(busy).toBeInstanceOf(Error);
  expect(busy).not.toBeInstanceOf(AlreadyDecidedError);
  row.busy = false;
  row.status = 'active';
  await expect(acceptPartyRequest(CAMPAIGN, CAMPAIGN, CAMPAIGN)).rejects.toBeInstanceOf(AlreadyDecidedError);
});

it('answers a request that waits', async () => {
  expect(await send('PATCH')).toEqual([200, 'active']);
  row.status = 'requested';
  expect(await send('DELETE', { onlyRequest: true })).toEqual([200, null]);
});

it('declines nothing another DM role accepted, and accepts nothing that was declined', async () => {
  row.status = 'active';
  expect(await send('DELETE', { onlyRequest: true })).toEqual([409, 'active']);
  expect(await send('PATCH')).toEqual([409, 'active']);
  row.status = null;
  expect(await send('PATCH')).toEqual([409, null]);
});

it('still takes a member out, and refuses unknown keys', async () => {
  row.status = 'active';
  expect(await send('DELETE', { other: true })).toEqual([400, 'active']);
  expect(await send('PATCH', { onlyRequest: true })).toEqual([400, 'active']);
  expect(await send('DELETE')).toEqual([200, null]);
});
