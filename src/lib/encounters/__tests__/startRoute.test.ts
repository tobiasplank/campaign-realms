/** Nobody starts or joins as a player character who no longer is one (src/pages/api/campaigns/[id]/encounters.ts) */
import type { APIContext } from 'astro';
import { beforeEach, expect, it, vi } from 'vitest';
import { POST } from '../../../pages/api/campaigns/[id]/encounters';

const CAMPAIGN = '01a2425b-785b-7000-8000-0000000000c2';
const FIGHT = '01a2425b-785b-7000-8000-0000000000f1';
const BRAM = '01a2425b-785b-7000-8000-0000000000b1';
const IVO = '01a2425b-785b-7000-8000-0000000000b2';
const database = vi.hoisted(() => ({ played: [] as string[], called: [] as string[] }));

vi.mock('../../supabase', () => ({
  createSupabaseServerClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: '00000000-0000-4000-8000-0000000000aa' } } }) },
    rpc: async (name: string) => {
      database.called.push(name);
      return { data: '01a2425b-785b-7000-8000-0000000000f1', error: null };
    },
    from: () => {
      let ids: readonly string[] = [];
      const query = {
        select: () => query,
        eq: () => query,
        in: (_column: string, list: readonly string[]) => {
          ids = list;
          return query;
        },
        maybeSingle: async () => ({ data: { campaign_id: '01a2425b-785b-7000-8000-0000000000c2' }, error: null }),
        then: (done: (answer: unknown) => unknown) => Promise.resolve({ data: database.played.filter((id) => ids.includes(id)).map((id) => ({ id })), error: null }).then(done),
      };
      return query;
    },
  }),
}));

async function send(body: object) {
  const url = new URL(`https://realm.test/api/campaigns/${CAMPAIGN}/encounters`);
  const request = new Request(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return (await POST({ url, request, params: { id: CAMPAIGN }, locals: { locale: 'en' } } as unknown as APIContext)).status;
}

beforeEach(() => void Object.assign(database, { played: [BRAM], called: [] }));

it.each([
  ['start_encounter', { action: 'start' }],
  ['register_encounter_characters', { action: 'register', encounterId: FIGHT }],
])('%s takes player characters only', async (name, body) => {
  expect(await send({ ...body, characterIds: [BRAM, IVO] })).toBe(409);
  expect(database.called).toEqual([]);
  expect(await send({ ...body, characterIds: [BRAM, BRAM] })).toBe(200);
  expect(await send({ ...body, characterIds: [] })).toBe(200);
  expect(database.called).toEqual([name, name]);
});
