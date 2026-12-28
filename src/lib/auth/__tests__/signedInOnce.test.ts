/** Who is signed in is asked once per request: a later question without an answer must not look like nobody is signed in. */
import type { APIContext, AstroCookies } from 'astro';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GET as events } from '../../../pages/api/events';
import { GET as notifications } from '../../../pages/api/notifications';
import { createSupabaseServerClient } from '../../supabase';
import { isUnclear } from '../sessionEnd';

const account = (id: string) => ({ id, aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' });
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** Whom the service was asked about, by token; `answers` says for each question whether it answers */
let asked: string[];
let answers: (question: number) => boolean;

beforeEach(() => {
  vi.stubEnv('PUBLIC_SUPABASE_URL', 'https://realm.example');
  vi.stubEnv('PUBLIC_SUPABASE_ANON_KEY', 'anon');
  asked = [];
  answers = () => true;
  vi.stubGlobal('fetch', async (address: string, init: RequestInit) => {
    const path = new URL(address).pathname;
    const id = (new Headers(init.headers).get('Authorization') ?? '').replace('Bearer token-', '');
    if (path === '/auth/v1/user' && init.method === 'GET') {
      asked.push(id);
      const question = asked.length;
      await new Promise((done) => setTimeout(done, id === 'mira' ? 5 : 1));
      return answers(question) ? reply(account(id)) : reply({}, 503);
    }
    if (path === '/auth/v1/user') return reply(account(id));
    if (path === '/auth/v1/token') return reply({ access_token: 'token-ben', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, user: account('ben') });
    if (path === '/auth/v1/logout') return new Response(null, { status: 204 });
    return reply([]);
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function requestOf(id: string) {
  const session = { access_token: `token-${id}`, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: account(id) };
  const cookies = { get: () => undefined, set: () => undefined, delete: () => undefined } as unknown as AstroCookies;
  const url = new URL('https://realm.example/api/events');
  const request = new Request(url, { headers: { Cookie: `sb-realm-auth-token=base64-${Buffer.from(JSON.stringify(session)).toString('base64url')}` } });
  const supabase = createSupabaseServerClient({ cookies, request });
  return { context: { cookies, request, url, locals: { supabase } } as unknown as APIContext, supabase };
}
const who = async ({ supabase }: ReturnType<typeof requestOf>) => (await supabase.auth.getUser()).data.user?.id ?? null;

it.each([
  ['notifications', notifications],
  ['events', events],
])('keeps the first answer when a second would not come: %s', async (_name, route) => {
  answers = (question) => question === 1;
  const request = requestOf('mira');
  expect(await who(request)).toBe('mira');
  expect((await route(request.context)).status).not.toBe(401);
  expect(asked).toEqual(['mira']);
});

it('never takes the answer of another request', async () => {
  const [mira, ben] = [requestOf('mira'), requestOf('ben')];
  expect(await Promise.all([who(mira), who(ben)])).toEqual(['mira', 'ben']);
  expect(await Promise.all([who(ben), who(mira)])).toEqual(['ben', 'mira']);
  expect(await who(requestOf('mira'))).toBe('mira');
  expect(asked.sort()).toEqual(['ben', 'mira', 'mira']);
});

it('does not keep a missing answer', async () => {
  answers = (question) => question > 1;
  const request = requestOf('mira');
  expect(isUnclear((await request.supabase.auth.getUser()).error)).toBe(true);
  expect(await who(request)).toBe('mira');
});

it('asks again after the account or the sign-in changed', async () => {
  const request = requestOf('mira');
  await who(request);
  await request.supabase.auth.updateUser({ data: { language: 'de' } });
  expect(await who(request)).toBe('mira');
  expect(asked).toHaveLength(2);
  await request.supabase.auth.signInWithPassword({ email: 'ben@example.test', password: 'x' });
  expect(await who(request)).toBe('ben');
  await request.supabase.auth.signOut({ scope: 'local' });
  expect(await who(request)).toBeNull();
});

it('drops an answer that a change overtook', async () => {
  const request = requestOf('mira');
  const early = who(request);
  await request.supabase.auth.updateUser({ data: { language: 'de' } });
  await early;
  await who(request);
  expect(asked).toHaveLength(2);
});
