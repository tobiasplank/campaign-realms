/** The password sign-in says that a password is wrong only when the service said so */
import type { APIContext } from 'astro';
import { beforeEach, expect, it, vi } from 'vitest';
import { POST } from '../../../pages/api/auth/login';

const server = vi.hoisted(() => ({ lookup: null as object | null, known: true, error: null as object | null }));
vi.mock('../../supabase', () => ({
  // The password is checked on a client that keeps no session
  createSupabaseAnonClient: () => ({ auth: { signInWithPassword: async () => ({ data: { user: null, session: null }, error: server.error }) } }),
  createSupabaseServiceClient: () => ({ rpc: () => ({ maybeSingle: async () => ({ data: server.known && !server.lookup ? { email: 'mira@example.test' } : null, error: server.lookup }) }) }),
}));
vi.mock('../../settings', () => ({ getSystemSettings: async () => ({ auth_enabled: true, password_auth_allowed: true }) }));
vi.mock('../devices', () => ({ DEVICE_COOKIE: 'device', noteSignIn: async () => undefined, knownDevice: async () => null }));

async function login(identifier: string, error: object, device = false): Promise<[number, unknown]> {
  const request = new Request('https://realm.example/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier, password: 'the password' }) });
  server.error = error;
  const response = await POST({ request, cookies: { has: () => device }, locals: { supabase: {} } } as unknown as APIContext);
  return [response.status, await response.json()];
}
const refused = { status: 400, code: 'invalid_credentials' };

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  Object.assign(server, { lookup: null, known: true });
});

it('names wrong credentials when the service refuses them', async () => {
  expect(await login('mira@example.test', refused)).toEqual([400, { error: 'invalidCredentials' }]);
  server.known = false;
  expect(await login('mira', refused)).toEqual([400, { error: 'invalidCredentials' }]);
});

it.each([{ status: 0 }, { status: 500 }, { status: 503 }, {}])('asks to try again later when it gives no answer (%o)', async (error) => {
  expect(await login('mira@example.test', error)).toEqual([503, { error: 'tryLater' }]);
});

it('asks to wait after too many tries', async () => {
  expect(await login('mira@example.test', { status: 429 })).toEqual([429, { error: 'rateLimited' }]);
});

it('asks to try again later when the user name can not be looked up', async () => {
  server.lookup = { code: '57014' };
  expect(await login('mira', refused)).toEqual([503, { error: 'tryLater' }]);
});

it('still checks the password of an email when only its device can not be looked up', async () => {
  server.lookup = { code: '57014' };
  expect(await login('mira@example.test', refused, true)).toEqual([400, { error: 'invalidCredentials' }]);
});
