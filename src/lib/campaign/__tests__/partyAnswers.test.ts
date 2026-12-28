/** Answers to a party request count only while it waits: a decline never takes out a member, and the slower DM role hears it (409) */
import type { APIContext } from 'astro';
import { beforeEach, expect, it, vi } from 'vitest';
import { DELETE, PATCH } from '../../../pages/api/campaigns/[id]/parties';

const CAMPAIGN = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const row = vi.hoisted(() => ({ status: null as string | null }));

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
      select: () => ({ maybeSingle: async () => ({ data: run()[0] ?? null, error: null }), then: (done: (answer: unknown) => void) => done({ data: run(), error: null }) }),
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
