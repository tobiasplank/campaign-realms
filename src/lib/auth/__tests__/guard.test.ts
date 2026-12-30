/**
 * The middleware's guard around the sign-in: who passes, who confirms the
 * second factor first, and what happens while the sign-in can't be checked.
 */
import type { APIContext, MiddlewareHandler } from 'astro';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { onRequest } from '../../../middleware';

const server = vi.hoisted(() => ({
  user: null as null | object,
  error: null as null | { status?: number; code?: string },
  throws: false,
  level: 'aal1' as string | null,
  by: 'mail' as string | null | undefined,
  waiting: false,
  kept: vi.fn(),
}));
vi.mock('../confirmedSessions', async (original) => ({ ...(await original<typeof import('../confirmedSessions')>()), readConfirmation: async () => server.by }));

vi.mock('astro:middleware', () => ({ defineMiddleware: (handler: unknown) => handler, sequence: (...handlers: MiddlewareHandler[]) => handlers.at(-1) }));
vi.mock('../profileFlags', () => ({ readProfileFlags: async () => ({ isAdmin: false, isBanned: false, mfaEnabled: false }) }));
vi.mock('../../settings', () => ({ getSystemSettings: async () => ({ maintenance_mode: false, mfa_enforced_globally: false }) }));
vi.mock('../../releases/store', () => ({ loadReleaseNotes: async () => [] }));
vi.mock('../../storage/removals', () => ({ keepRemoving: () => undefined }));
vi.mock('../../supabase', () => ({
  refusedByService: () => (server.error?.status ?? 0) >= 400 && (server.error?.status ?? 0) < 500,
  keepSessionCookies: server.kept,
  dropSessionCookies: () => undefined,
  createSupabaseServiceClient: () => null,
  createSupabaseServerClient: () => ({
    auth: {
      getUser: async () => {
        if (server.throws) throw new Error('unreachable');
        return { data: { user: server.user }, error: server.error };
      },
      // What the stored session says about factors is never asked for
      getSession: async () => ({ data: { session: null } }),
      mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: server.level, nextLevel: server.level }, error: null }) },
    },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { username: 'mira', public_key_x25519: 'key' }, error: null }) }) }) }),
  }),
}));

const MIRA = { id: 'mira', email: 'mira@example.test', user_metadata: {}, app_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
const FACTOR = { id: 'app', status: 'verified', factor_type: 'totp' };

/** Where the request ends: `page`, `shows <address>`, `to <address>` or the status of an API answer */
async function ask(path: string, headers: Record<string, string> = {}): Promise<string> {
  const url = new URL(path, 'https://realm.example');
  const context = {
    url,
    request: new Request(url, { headers }),
    locals: {},
    cookies: { get: () => undefined, has: () => server.waiting, set: () => undefined, delete: () => undefined },
    redirect: (to: string) => new Response(null, { status: 302, headers: { Location: to } }),
  } as unknown as APIContext;
  const response = await onRequest(context, async (to) => new Response(to ? `shows ${String(to)}` : 'page'));
  if (!(response instanceof Response)) throw new Error('no answer');
  const target = response.headers.get('Location');
  if (target) return `to ${target}`;
  return response.status === 200 ? await response.text() : String(response.status);
}

beforeEach(() => Object.assign(server, { user: MIRA, error: null, throws: false, level: 'aal1', by: 'mail', waiting: false }));

describe('signed-in members', () => {
  it('pass with a mailed code', async () => {
    expect(await ask('/dashboard')).toBe('page');
    expect(await ask('/api/user/profile')).toBe('page');
  });

  it('confirm with a mailed code when nothing else says who they are', async () => {
    server.by = null;
    expect(await ask('/dashboard')).toBe('to /login/mfa?redirect=%2Fdashboard');
    expect(await ask('/login/mfa')).toBe('page');
    for (const path of ['/api/user/profile', '/api/events', '/api/auth/mfa/enroll', '/api/user/password', '/api/crypto/vault', '/api/admin/users']) expect(await ask(path)).toBe('401');
    for (const path of ['/api/auth/mfa/challenge', '/api/auth/mfa/send', '/api/auth/logout', '/privacy']) expect(await ask(path)).toBe('page');
    // No mail arrives: the link of an older one and the recovery seed still help
    for (const path of ['/login/forgot?way=seed', '/api/auth/confirm?type=recovery']) expect(await ask(path)).toBe('page');
    server.by = 'mail';
    expect(await ask('/login/mfa')).toBe('to /dashboard');
    expect(await ask('/login/forgot?way=seed')).toBe('to /dashboard');
  });

  it('reach the code page before there is a session, only while they wait for a code', async () => {
    Object.assign(server, { user: null, error: { status: 400, code: 'session_missing' } });
    expect(await ask('/login/mfa')).toBe('to /login');
    server.waiting = true;
    expect(await ask('/login/mfa')).toBe('page');
  });

  it('confirm the second factor their account has', async () => {
    server.user = { ...MIRA, factors: [FACTOR] };
    expect(await ask('/dashboard')).toBe('to /login/mfa?redirect=%2Fdashboard');
    expect(await ask('/login/mfa')).toBe('page');
    for (const path of ['/api/user/profile', '/api/events', '/api/auth/mfa/enroll', '/api/auth/mfa/unenroll', '/api/crypto/vault']) expect(await ask(path)).toBe('401');
    server.level = 'aal2';
    expect(await ask('/dashboard')).toBe('page');
    expect(await ask('/api/user/profile')).toBe('page');
  });
});

describe('while the sign-in can not be checked', () => {
  it.each([
    ['the service is down', { user: null, error: { status: 503 } }],
    ['it is not reachable', { user: null, error: { status: 0 } }],
    ['it takes no more requests', { user: null, error: { status: 429 } }],
    ['another request renews the same sign-in', { user: null, error: { status: 409 } }],
    ['the question fails', { throws: true }],
    ['the level is missing', { level: null }],
    ['nobody knows whether it was confirmed', { by: undefined }],
  ])('shows so instead of the page when %s', async (_name, state) => {
    Object.assign(server, state);
    for (const path of ['/dashboard', '/campaigns/abc', '/catalog', '/assistant', '/join/abc', '/admin', '/login/mfa']) expect(await ask(path)).toBe('shows /unavailable');
    for (const path of ['/api/user/profile', '/api/admin/users', '/api/auth/mfa/enroll', '/api/auth/reset']) expect(await ask(path)).toBe('503');
  });

  it('never takes it for another account', async () => {
    Object.assign(server, { user: null, error: { status: 503 } });
    expect(await ask('/api/user/profile', { 'X-Realm-Account': 'mira' })).toBe('503');
  });

  it('keeps open what needs no account', async () => {
    Object.assign(server, { user: null, error: { status: 503 } });
    for (const path of ['/imprint', '/login', '/art/a.webp', '/assistant/realms.zip', '/api/auth/login', '/api/auth/logout', '/api/auth/confirm', '/api/bug-reports']) expect(await ask(path)).toBe('page');
  });
});

it('sends signed-out visitors to the sign-in', async () => {
  Object.assign(server, { user: null, error: { status: 400, code: 'session_missing' } });
  expect(await ask('/dashboard')).toBe('to /login?redirect=%2Fdashboard');
  expect(await ask('/api/user/profile')).toBe('page');
});

it('tells an open page that its sign-in was ended, and keeps the cookies for the other pages', async () => {
  Object.assign(server, { user: null, error: { status: 403, code: 'session_not_found' } });
  server.kept.mockClear();
  expect(await ask('/dashboard')).toBe('to /login?redirect=%2Fdashboard');
  expect(await ask('/api/user/profile', { 'X-Realm-Account': 'mira' })).toBe('401');
  expect(server.kept).toHaveBeenCalledTimes(2);
});
