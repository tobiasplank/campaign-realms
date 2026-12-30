/** Setting up and turning off the second factor: which session may, and what stays when an answer is missing. */
import type { APIContext } from 'astro';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as enroll } from '../../../pages/api/auth/mfa/enroll';
import { POST as unenroll } from '../../../pages/api/auth/mfa/unenroll';
import { sendMail } from '../../mail/send';

type Factor = { id: string; status: string; factor_type: string };
const server = vi.hoisted(() => ({
  /** What the account's answer and the full list say; they may differ for a moment */
  account: [] as Factor[],
  listed: [] as Factor[],
  level: 'aal1' as string | null,
  listFails: false,
  removed: [] as string[],
  /** Deleting gets no answer; `lost` when it worked all the same */
  deleting: 'works' as 'works' | 'fails' | 'lost',
  mails: [] as string[],
  enrolled: 0,
  forgot: 0,
  /** The code was shown in the last ten minutes */
  fresh: true as boolean | undefined,
  asked: [] as string[],
}));
const TOKEN = vi.hoisted(() => `a.${Buffer.from(JSON.stringify({ session_id: '0190a000-0000-7000-8000-0000000000aa' })).toString('base64url')}.c`);
vi.mock('../trustedDevices', async (original) => ({ ...(await original<typeof import('../trustedDevices')>()), forgetTrust: async () => Boolean((server.forgot += 1)) }));
vi.mock('../confirmedSessions', async (original) => ({ ...(await original<typeof import('../confirmedSessions')>()), confirmSession: async () => true, readConfirmation: async () => ({ method: 'mail', at: 0 }), hasFreshCode: async (...args: unknown[]) => (server.asked.push(String(args[3])), server.fresh) }));

vi.mock('../../mail/send', () => ({ sendMail: vi.fn() }));
vi.mock('../devices', () => ({ knownDevice: async () => null, describeDevice: () => 'Firefox' }));
vi.mock('../../mail/security', async (original) => ({ ...(await original<typeof import('../../mail/security')>()), sendSecurityMail: async (_user: unknown, kind: string) => void server.mails.push(kind) }));
vi.mock('../../settings', () => ({ getSystemSettings: async () => ({ mfa_enforced_globally: false }) }));
vi.mock('../../supabase', () => ({
  createSupabaseServerClient: () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: 'mira', email: 'mira@example.test', user_metadata: {}, factors: server.account } }, error: null }),
      updateUser: async () => ({ error: null }),
      getSession: async () => ({ data: { session: { access_token: TOKEN, refresh_token: 'r' } }, error: null }),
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
    rpc: async (name: string) => (server.asked.push(name), { data: 'opened', error: null }),
    from: () => ({ delete: () => ({ eq: async () => ({ error: null }) }), update: () => ({ eq: async () => ({ error: null }) }), select: () => ({ eq: () => ({ is: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }) }),
    auth: {
      admin: {
        mfa: {
          listFactors: async () => (server.listFails ? { data: null, error: { status: 503 } } : { data: { factors: server.listed }, error: null }),
          deleteFactor: async ({ id }: { id: string }) => {
            if (server.deleting === 'fails') return { data: null, error: { status: 503 } };
            server.removed.push(id);
            server.listed = server.listed.filter((factor) => factor.id !== id);
            return { data: null, error: server.deleting === 'lost' ? { status: 0 } : null };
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
  return (await route({ request, url, cookies: { get: () => undefined, has: () => false, set: () => undefined, delete: () => undefined }, locals: { locale: 'en', t: (key: string) => key } } as unknown as APIContext)).status;
};

beforeEach(() => {
  Object.assign(server, { account: [], listed: [], level: 'aal1', listFails: false, removed: [], deleting: 'works', mails: [], enrolled: 0, forgot: 0, fresh: true, asked: [] });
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
    expect(server.forgot).toBe(1);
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

describe.each([
  ['setting up another app', enroll, { account: [APP], listed: [APP], level: 'aal2' }, 'app'],
  ['turning the app off', unenroll, { account: [APP], listed: [APP], level: 'aal2' }, 'app'],
  ['setting up the first app', enroll, {}, 'mail'],
] as const)('%s', (_what, route, state, factor) => {
  it('takes a code shown just now', async () => {
    Object.assign(server, state, { fresh: false });
    vi.mocked(sendMail).mockResolvedValue(true);
    expect(await send(route)).toBe(401);
    expect(server.asked).toEqual([factor, 'open_sign_in_attempt']);
    Object.assign(server, { fresh: undefined });
    expect(await send(route)).toBe(503);
    expect([server.removed, server.enrolled, server.forgot]).toEqual([[], 0, 0]);
  });
});

it('changes no app while no mail gets out', async () => {
  server.fresh = false;
  vi.mocked(sendMail).mockResolvedValue(false);
  expect(await send(enroll)).toBe(503);
  expect([server.enrolled, server.asked.includes('take_back_sign_in_code')]).toEqual([0, true]);
});

it('sets up the first factor from an ordinary session, also after a broken-off try', async () => {
  server.listed = [HALF];
  expect(await send(enroll)).toBe(200);
  expect(server.removed).toEqual(['half']);
  expect(server.enrolled).toBe(1);
});

it.each([
  ['works', 200, ['mfaReplaced']],
  ['lost', 200, ['mfaReplaced']],
  ['fails', 503, []],
] as const)('tells about the replaced factor only when it is gone (deleting %s)', async (deleting, status, mails) => {
  Object.assign(server, { account: [APP], listed: [APP], level: 'aal2', deleting });
  expect(await send(enroll)).toBe(status);
  expect(server.mails).toEqual(mails);
  expect(server.enrolled).toBe(status === 200 ? 1 : 0);
});
