/** Copies are compared by DM roles only (src/pages/api/campaigns/[id]/encounter-copies.ts) */
import type { APIContext } from 'astro';
import { beforeEach, expect, it, vi } from 'vitest';
import { GET } from '../../../pages/api/campaigns/[id]/encounter-copies';

const CAMPAIGN = '01a2425b-785b-7000-8000-0000000000c2';
const database = vi.hoisted(() => ({ role: null as string | null, broken: false, asked: [] as string[] }));

vi.mock('../../supabase', () => ({
  createSupabaseServerClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: '00000000-0000-4000-8000-0000000000aa' } } }) },
    from: (table: string) => {
      database.asked.push(table);
      const member = { data: database.role ? { role: database.role } : null, error: database.broken ? { code: 'XX000' } : null };
      const query = {
        select: () => query,
        eq: () => query,
        or: () => query,
        not: () => query,
        order: () => query,
        limit: () => query,
        maybeSingle: async () => member,
        then: (done: (answer: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(done),
      };
      return query;
    },
  }),
}));

async function ask() {
  const url = new URL(`https://realm.test/api/campaigns/${CAMPAIGN}/encounter-copies?check=1`);
  const response = await GET({ url, request: new Request(url), params: { id: CAMPAIGN }, locals: { locale: 'en' } } as unknown as APIContext);
  return { status: response.status, body: (await response.json()) as unknown };
}

beforeEach(() => void Object.assign(database, { role: null, broken: false, asked: [] }));

it.each(['player', 'guest', null])('gives a %s no copies to compare', async (role) => {
  database.role = role;
  expect((await ask()).status).toBe(403);
  expect(database.asked).toEqual(['campaign_members']);
});

it('gives them to a DM role', async () => {
  database.role = 'dm';
  expect(await ask()).toEqual({ status: 200, body: { success: true, checks: [] } });
});

it('says so when the role could not be read', async () => {
  database.broken = true;
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  expect((await ask()).status).toBe(500);
});
