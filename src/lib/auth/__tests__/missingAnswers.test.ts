/** Routes around accounts that stop when one of their reads gets no answer: provider sign-in, the seed's challenge, the last admin. */
import type { APIContext, APIRoute } from 'astro';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as ban } from '../../../pages/api/admin/users/ban';
import { POST as toggleAdmin } from '../../../pages/api/admin/users/toggle-admin';
import { GET as callback } from '../../../pages/api/auth/callback';
import { POST as seedChallenge } from '../../../pages/api/auth/seed-reset/challenge';

const OTHER = '0190a000-0000-7000-8000-000000000002';
const server = vi.hoisted(() => ({ down: '', admins: 2, written: [] as string[], signedOut: '', known: true, step: 'in' }));

/** A query of `table`; its reads are named `<table>`, a list of admins `admins` */
const table = vi.hoisted(() => (name: string) => {
  let read = name;
  let writes = false;
  const answer = () => {
    if (writes) {
      server.written.push(name);
      return { data: { id: 'challenge' }, error: null };
    }
    if (server.down === read) return { data: null, count: null, error: { code: '57014' } };
    if (read === 'admins') return { data: Array.from({ length: server.admins }, (_, i) => ({ id: String(i) })), error: null };
    if (name === 'user_key_vaults') return { data: null, error: null };
    return { data: { id: 'other', username: 'jonas', is_admin: true, is_banned: false, mfa_enabled: false, public_key_x25519: null, public_key_mlkem: null }, count: 0, error: null };
  };
  const chain: Record<string, unknown> = {};
  for (const step of ['select', 'gte', 'lt', 'neq', 'is']) chain[step] = () => chain;
  chain.eq = (column: string) => {
    if (column === 'is_admin') read = 'admins';
    return chain;
  };
  for (const step of ['insert', 'update']) chain[step] = () => { writes = true; return chain; };
  chain.delete = () => ({ lt: async () => ({ error: null }) });
  chain.single = chain.maybeSingle = async () => answer();
  chain.then = (resolve: (value: unknown) => void) => resolve(answer());
  return chain;
});

const service = vi.hoisted(() => () => ({
  from: table,
  rpc: () => ({ maybeSingle: async () => (server.down === 'account' ? { data: null, error: { code: '57014' } } : { data: server.known ? { id: 'mira' } : null, error: null }) }),
  auth: { admin: { updateUserById: async () => ({ error: null }) } },
}));

const exchange = vi.hoisted(() => ({
  exchangeCodeForSession: async () => ({ data: { user: { id: 'mira' }, session: {} }, error: null }),
  signOut: async ({ scope }: { scope?: string } = {}) => { server.signedOut = scope ?? 'global'; return { error: null }; },
}));
vi.mock('../signInAttempt', () => ({ continueSignIn: async () => ({ step: server.step, factor: 'mail', problem: 'codeMailFailed' }) }));
vi.mock('../../supabase', () => ({ createSupabaseExchangeClient: () => ({ auth: exchange }), createSupabaseServiceClient: service, getServiceRoleKey: () => 'secret' }));
vi.mock('../../settings', () => ({ getSystemSettings: async () => ({ auth_enabled: true }) }));
vi.mock('../devices', () => ({ noteSignIn: async () => undefined }));
vi.mock('../../audit', () => ({ logAdminAction: async () => undefined, getClientIp: () => null }));
vi.mock('../admin', () => ({ BAN_FOREVER: '1h', adminRequest: async () => ({ ok: true, db: service(), userId: 'me', locale: 'en' }) }));

async function send(route: APIRoute, path: string, body?: object): Promise<Response> {
  const url = new URL(path, 'https://realm.example');
  const request = new Request(url, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  const context = { request, url, locals: { locale: 'en', t: (key: string) => key, supabase: {} }, redirect: (to: string) => new Response(null, { status: 302, headers: { Location: to } }) };
  return route(context as unknown as APIContext);
}

beforeEach(() => {
  Object.assign(server, { down: '', admins: 2, written: [], signedOut: '', known: true, step: 'in' });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe('signing in with a provider', () => {
  it('goes on with the flags of the account, and only with them', async () => {
    expect((await send(callback, '/api/auth/callback?code=x')).headers.get('Location')).not.toContain('error=');
    server.down = 'profiles';
    expect((await send(callback, '/api/auth/callback?code=x')).headers.get('Location')).toContain('error=tryLater');
    // Other devices of the account stay signed in
    expect(server.signedOut).toBe('local');
  });
});

it('asks for the second factor after the provider too', async () => {
  server.step = 'code';
  expect((await send(callback, '/api/auth/callback?code=x&next=/catalog')).headers.get('Location')).toMatch(/^\/login\/mfa\?redirect=/);
  server.step = 'refused';
  expect((await send(callback, '/api/auth/callback?code=x')).headers.get('Location')).toContain('error=codeMailFailed');
});

describe('the challenge for the recovery seed', () => {
  it.each(['password_seed_challenges', 'account', 'profiles', 'user_key_vaults'])('stops without an answer about "%s"', async (down) => {
    server.down = down;
    const response = await send(seedChallenge, '/api/auth/seed-reset/challenge', { identifier: 'mira' });
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: 'tryLater' });
    expect(server.written).toEqual([]);
  });

  it.each(['profiles', 'user_key_vaults'])('answers the same about "%s" for an account that does not exist', async (down) => {
    Object.assign(server, { down, known: false });
    expect((await send(seedChallenge, '/api/auth/seed-reset/challenge', { identifier: 'nobody' })).status).toBe(503);
  });

  it('is made otherwise', async () => {
    expect((await send(seedChallenge, '/api/auth/seed-reset/challenge', { identifier: 'mira' })).status).toBe(200);
  });
});

describe.each([
  ['suspending', ban, { userId: OTHER }],
  ['taking the rights of', toggleAdmin, { userId: OTHER, isAdmin: false }],
])('%s an admin', (_name, route, body) => {
  it.each([
    ['works while there are others', { admins: 2 }, 200],
    ['is refused for the last one', { admins: 1 }, 400],
    ['stops when nobody knows how many there are', { down: 'admins' }, 500],
  ])('%s', async (_case, state, status) => {
    Object.assign(server, state);
    expect((await send(route, '/api/admin/users', body)).status).toBe(status);
    expect(server.written.length > 0).toBe(status === 200);
  });
});
