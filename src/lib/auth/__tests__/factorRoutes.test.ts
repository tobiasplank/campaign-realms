/** Setting up and turning off the second factor: which session may, and what stays when an answer is missing. */
import type { APIContext } from 'astro';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as enroll } from '../../../pages/api/auth/mfa/enroll';
import { POST as unenroll } from '../../../pages/api/auth/mfa/unenroll';

type Factor = { id: string; status: string; factor_type: string };
const server = vi.hoisted(() => ({
  /** What the account's answer and the full list say; they may differ for a moment */
  account: [] as Factor[],
  listed: [] as Factor[],
  level: 'aal1' as string | null,
  listFails: false,
  removed: [] as string[],
  enrolled: 0,
}));

vi.mock('../../mail/security', () => ({ sendSecurityMail: async () => undefined }));
vi.mock('../../settings', () => ({ getSystemSettings: async () => ({ mfa_enforced_globally: false }) }));
vi.mock('../../supabase', () => ({
  createSupabaseServerClient: () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: 'mira', email: 'mira@example.test', user_metadata: {}, factors: server.account } }, error: null }),
      updateUser: async () => ({ error: null }),
      mfa: {
        getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: server.level, nextLevel: server.level }, error: null }),
        enroll: async () => {
          server.enrolled += 1;
          return { data: { id: 'new', totp: { qr_code: 'q', secret: 's', uri: 'u' } }, error: null };
        },
      },
    },
  }),
  createSupabaseAnonClient: () => ({ auth: { signInWithPassword: async () => ({ error: null }) } }),
  createSupabaseServiceClient: () => ({
    from: () => ({ delete: () => ({ eq: async () => ({ error: null }) }), update: () => ({ eq: async () => ({ error: null }) }) }),
    auth: {
      admin: {
        mfa: {
          listFactors: async () => (server.listFails ? { data: null, error: { status: 503 } } : { data: { factors: server.listed }, error: null }),
          deleteFactor: async ({ id }: { id: string }) => {
            server.removed.push(id);
            return { data: null, error: null };
          },
        },
      },
    },
  }),
}));

const APP = { id: 'app', status: 'verified', factor_type: 'totp' };
const HALF = { id: 'half', status: 'unverified', factor_type: 'totp' };

const send = async (route: typeof enroll) => {
  const url = new URL('https://realm.example/api/auth/mfa');
  const request = new Request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'the password' }) });
  return (await route({ request, url, locals: { locale: 'en', t: (key: string) => key } } as unknown as APIContext)).status;
};

beforeEach(() => {
  Object.assign(server, { account: [], listed: [], level: 'aal1', listFails: false, removed: [], enrolled: 0 });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe.each([
  ['setting up', enroll],
  ['turning off', unenroll],
])('%s the second factor', (_name, route) => {
  it.each([
    ['the account', { account: [APP] }],
    ['the full list', { listed: [APP] }],
    ['both', { account: [APP], listed: [APP] }],
  ])('needs the confirmed session when %s name a factor', async (_from, state) => {
    Object.assign(server, state);
    expect(await send(route)).toBe(401);
    expect(server.removed).toEqual([]);
    expect(server.enrolled).toBe(0);
  });

  it('replaces or removes it from a confirmed session', async () => {
    Object.assign(server, { account: [APP], listed: [APP, HALF], level: 'aal2' });
    expect(await send(route)).toBe(200);
    expect(server.removed).toEqual(['app', 'half']);
  });

  it.each([
    ['the list', { listFails: true }],
    ['the level', { level: null }],
  ])('changes nothing without %s', async (_what, state) => {
    Object.assign(server, { account: [APP], listed: [APP], level: 'aal2' }, state);
    expect(await send(route)).toBe(503);
    expect(server.removed).toEqual([]);
    expect(server.enrolled).toBe(0);
  });
});

it('sets up the first factor from an ordinary session, also after a broken-off try', async () => {
  server.listed = [HALF];
  expect(await send(enroll)).toBe(200);
  expect(server.removed).toEqual(['half']);
  expect(server.enrolled).toBe(1);
});
