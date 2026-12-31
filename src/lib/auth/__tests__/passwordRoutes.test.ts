/**
 * The two routes that set a new login password (settings, reset with the
 * recovery seed) and the sign-in with a recovery code: what they do when one of their steps gets no answer. Every
 * step has a name in `STEPS`; the server below fails exactly the named one.
 */
import type { APIContext } from 'astro';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as complete } from '../../../pages/api/auth/seed-reset/complete';
import { POST as confirm } from '../../../pages/api/auth/mfa/challenge';
import { POST as change } from '../../../pages/api/user/password';
import { sha256Hex } from '../seedReset';

const server = vi.hoisted(() => ({
  /** Step that gets no answer */
  down: '',
  /** Step that is done, but whose answer gets lost */
  lost: '',
  /** Step the service refuses, with the status it answers */
  refused: {} as Record<string, number>,
  factors: [] as { id: string; status: string; factor_type: string }[],
  flag: false,
  codeUnused: true,
  password: 'old',
  done: [] as string[],
  mails: [] as string[],
  service: true,
  /** One of the last five passwords; undefined when nobody can say */
  used: false as boolean | undefined,
  noted: [] as string[],
  level: 'aal2',
}));
const TOKEN = vi.hoisted(() => `a.${Buffer.from(JSON.stringify({ session_id: '0190a000-0000-7000-8000-0000000000aa' })).toString('base64url')}.c`);


vi.mock('../../mail/security', () => ({ sendSecurityMail: async (_user: unknown, kind: string) => void server.mails.push(kind) }));
// A device of its own for every request, so wrong codes of one test never count in another (guessLimit.test.ts)
let devices = 0;
vi.mock('../devices', () => ({ noteSignIn: async () => undefined, knownDevice: async () => `device ${(devices += 1)}` }));
vi.mock('../../mfa/recoveryCodes', () => ({ hashRecoveryCode: async (code: string) => `hash of ${code}` }));

vi.mock('../trustedDevices', async (original) => ({ ...(await original<typeof import('../trustedDevices')>()), forgetTrust: async () => Boolean(server.done.push('forget devices')) }));
// Tested with the codes themselves (secondFactor.test.ts)
vi.mock('../confirmedSessions', async (original) => ({ ...(await original<typeof import('../confirmedSessions')>()), confirmSession: async () => true, readConfirmation: async () => ({ method: 'mail', at: 0 }), hasFreshCode: async () => true }));

// Tested on its own (passwordHistory.test.ts)
vi.mock('../passwordHistory', () => ({ wasUsed: async () => server.used, noteUsed: async (_service: unknown, _id: string, password: string) => void server.noted.push(password), noteFirst: async (_service: unknown, _id: string, password: string) => void server.noted.push(`first ${password}`) }));

/** The answer of a step: its error, or what `run` gives */
const step = vi.hoisted(() => <T,>(name: string, run: () => T) => {
  server.done.push(name);
  if (server.down === name) return { data: null, error: { status: 503, code: 'unavailable' } };
  if (server.refused[name]) return { data: null, error: { status: server.refused[name], code: 'refused' } };
  const data = run();
  if (server.lost === name) return { data: null, error: { status: 0, code: 'lost' } };
  return { data, error: null };
});

vi.mock('../../supabase', () => {
  const USER = { id: 'member', email: 'mira@example.test', user_metadata: { username: 'mira' }, created_at: '2026-01-01T00:00:00Z' };
  /** A query builder whose chain ends in `answer` */
  const query = (answer: () => unknown) => {
    const chain: Record<string, unknown> = {};
    for (const name of ['eq', 'select']) chain[name] = () => chain;
    chain.maybeSingle = async () => answer();
    chain.then = (resolve: (value: unknown) => void) => resolve(answer());
    return chain;
  };
  const claimCode = () => {
    const found = server.codeUnused;
    server.codeUnused = false;
    return found;
  };
  const from = (table: string) => ({
    select: () => query(() => step('flag', () => ({ is_admin: false, is_banned: false, mfa_enabled: server.flag }))),
    update: (row: Record<string, unknown>) => {
      if (table === 'password_seed_challenges') return query(() => step('close', () => null));
      if (table === 'user_recovery_codes' && row.is_used === false) return query(() => step('give back', () => void (server.codeUnused = true)));
      if (table === 'user_recovery_codes') return query(() => step('recovery code', () => (claimCode() ? [{ id: 'code' }] : [])));
      return query(() => step('write flag', () => { if ('mfa_enabled' in row) server.flag = row.mfa_enabled === true; }));
    },
  });
  const session = {
    auth: {
      getUser: async () => ({ data: { user: USER }, error: null }),
      getSession: async () => ({ data: { session: { access_token: TOKEN, refresh_token: 'r' } }, error: null }),
      verifyOtp: async () => step('sign in', () => ({})),
      signInWithPassword: async () => step('new session', () => ({})),
      signOut: async ({ scope }: { scope: string }) => step(`sign out ${scope}`, () => null),
      updateUser: async () => step('password', () => void (server.password = 'new')),
      mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: server.level }, error: null }), challengeAndVerify: async () => step('code', () => ({})), listFactors: async () => step('own factors', () => ({ totp: server.factors.filter((factor) => factor.status === 'verified') })) },
    },
  };
  return {
    createSupabaseServerClient: () => session,
    createSupabaseAnonClient: () => ({
      auth: {
        signInWithPassword: async () => step('current password', () => ({})),
        mfa: { challengeAndVerify: async () => step('code', () => ({})) },
      },
    }),
    createSupabaseServiceClient: () =>
      server.service
        ? {
            from,
            rpc: () => ({ maybeSingle: async () => step('challenge', () => ({ user_id: 'member', secret_hash: PROOF_HASH.value })) }),
            auth: {
              admin: {
                getUserById: async () => { const { data, error } = step('account', () => USER); return { data: { user: data }, error }; },
                generateLink: async () => { const { data, error } = step('link', () => ({ hashed_token: 'token' })); return { data: { properties: data }, error }; },
                updateUserById: async (_id: string, change: { password?: string }) => (change.password ? step('password', () => void (server.password = 'new')) : step('metadata', () => ({}))),
                mfa: {
                  listFactors: async () => step('factors', () => ({ factors: server.factors })),
                  deleteFactor: async ({ id }: { id: string }) => step(`remove ${id}`, () => void (server.factors = server.factors.filter((factor) => factor.id !== id))),
                },
              },
            },
          }
        : null,
  };
});

const PROOF_HASH = vi.hoisted(() => ({ value: '' }));
const PROOF = Buffer.from(new Uint8Array(32).fill(9)).toString('base64');
PROOF_HASH.value = sha256Hex(new Uint8Array(32).fill(9));

const APP = { id: 'app', status: 'verified', factor_type: 'totp' };
const HALF = { id: 'half', status: 'unverified', factor_type: 'totp' };
const RECOVERY = 'ABCD-EFGH';
const NEW = 'vR7#mq2Zt!wK';
const TOTP = '123456';

async function send(route: typeof complete, path: string, body: object) {
  const { createSupabaseServerClient } = await import('../../supabase');
  const url = new URL(path, 'https://realm.example');
  const request = new Request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const context = { request, url, cookies: { get: () => undefined, has: () => false, set: () => undefined, delete: () => undefined }, locals: { locale: 'en', t: (key: string) => key, supabase: createSupabaseServerClient({} as APIContext) } } as unknown as APIContext;
  const response = await route(context);
  const answer = (await response.json()) as { error?: string; success?: boolean };
  return { status: response.status, error: answer.error };
}
const reset = (mfaCode?: string) =>
  send(complete, '/api/auth/seed-reset/complete', { challengeId: '0190a000-0000-7000-8000-000000000001', proof: PROOF, password: NEW, confirmPassword: NEW, mfaCode });
const settings = (totpCode = '') =>
  send(change, '/api/user/password', { currentPassword: 'the old password', newPassword: NEW, confirmNewPassword: NEW, totpCode });

const LATER_RESET = { status: 503, error: 'tryLater' };
const LATER_SETTINGS = { status: 503, error: 'Something went wrong on the server. Please try again later.' };

beforeEach(() => {
  Object.assign(server, { down: '', lost: '', refused: {}, factors: [APP], flag: true, codeUnused: true, password: 'old', done: [], mails: [], service: true, used: false, noted: [], level: 'aal2' });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

/** Nothing of the account is different from before */
const expectUntouched = () => {
  expect(server.password).toBe('old');
  expect(server.factors).toContainEqual(APP);
  expect(server.flag).toBe(true);
  expect(server.codeUnused).toBe(true);
};

describe('new login password with the recovery seed', () => {
  it.each([
    ['without a second factor', undefined, []],
    ['with a code of the app', TOTP, [APP]],
    ['with a recovery code', RECOVERY, [HALF, APP]],
  ])('sets it %s', async (_name, code, factors) => {
    server.factors = factors;
    expect(await reset(code)).toEqual({ status: 200, error: undefined });
    expect(server.password).toBe('new');
  });

  it('asks for the code, and says when it is wrong', async () => {
    expect(await reset()).toEqual({ status: 401, error: 'mfaRequired' });
    server.refused = { code: 422 };
    expect(await reset(TOTP)).toEqual({ status: 403, error: 'mfaInvalid' });
    server.codeUnused = false;
    expect(await reset(RECOVERY)).toEqual({ status: 403, error: 'mfaInvalid' });
    expect(server.password).toBe('old');
    expect(server.factors).toEqual([APP]);
  });

  it.each(['challenge', 'factors', 'account', 'link', 'sign in', 'code', 'password'])('stops when the step "%s" gets no answer', async (down) => {
    server.down = down;
    expect(await reset(TOTP)).toEqual(LATER_RESET);
    expectUntouched();
  });

  it.each(['challenge', 'factors'])('stops without a code too when the step "%s" gets no answer', async (down) => {
    server.down = down;
    expect(await reset()).toEqual(LATER_RESET);
    expect(server.done.at(-1)).toBe(down);
    expectUntouched();
  });

  it.each(['recovery code', 'password'])('keeps code and factor when the step "%s" gets no answer', async (down) => {
    server.down = down;
    expect(await reset(RECOVERY)).toEqual(LATER_RESET);
    expectUntouched();
    expect(server.done).toContain('sign out local');
  });

  it('keeps code and factor when the password is refused', async () => {
    server.refused = { password: 422 };
    expect((await reset(RECOVERY)).status).toBe(503);
    expectUntouched();
  });

  it('gives the code back when only the answer to the claim got lost', async () => {
    server.lost = 'recovery code';
    expect(await reset(RECOVERY)).toEqual(LATER_RESET);
    expectUntouched();
  });

  it('sets the password before it removes the factor', async () => {
    await reset(RECOVERY);
    expect(server.done.indexOf('password')).toBeLessThan(server.done.indexOf('remove app'));
    expect(server.done.indexOf('remove app')).toBeLessThan(server.done.indexOf('new session'));
    expect({ factors: server.factors, flag: server.flag, unused: server.codeUnused }).toEqual({ factors: [], flag: false, unused: false });
  });

  it('keeps the new password when the factor stays, and the code for the sign-in', async () => {
    server.down = 'remove app';
    expect((await reset(RECOVERY)).status).toBe(200);
    expect({ password: server.password, factors: server.factors, flag: server.flag, unused: server.codeUnused }).toEqual({ password: 'new', factors: [APP], flag: true, unused: true });
  });

  it('leaves the flag off when only the answer to the removal got lost', async () => {
    server.lost = 'remove app';
    expect((await reset(RECOVERY)).status).toBe(200);
    expect({ factors: server.factors, flag: server.flag, unused: server.codeUnused }).toEqual({ factors: [], flag: false, unused: false });
  });

  it('goes on when only the note of it fails', async () => {
    for (const down of ['metadata', 'close', 'new session']) {
      Object.assign(server, { down, factors: [APP], flag: true, codeUnused: true, password: 'old' });
      expect((await reset(RECOVERY)).status).toBe(200);
      expect(server.password).toBe('new');
    }
    Object.assign(server, { down: 'sign out others', factors: [APP], password: 'old' });
    expect((await reset(TOTP)).status).toBe(200);
  });

  it('names a refused sign-in as before', async () => {
    server.refused = { 'sign in': 403 };
    expect(await reset(TOTP)).toEqual({ status: 403, error: 'seedResetFailed' });
    server.refused = { account: 404 };
    expect(await reset(TOTP)).toEqual({ status: 403, error: 'seedResetFailed' });
  });

  it('needs the service client', async () => {
    server.service = false;
    expect(await reset(TOTP)).toEqual(LATER_RESET);
  });
});

describe('new login password in the settings', () => {
  it.each([
    ['without a second factor', '', [], false],
    ['with a code of the app', TOTP, [APP], true],
    ['with a recovery code', RECOVERY, [APP], true],
  ])('sets it %s', async (_name, code, factors, flag) => {
    Object.assign(server, { factors, flag });
    expect((await settings(code)).status).toBe(200);
    expect(server.password).toBe('new');
  });

  it.each([
    ['the flag alone', { factors: [], flag: true }],
    ['a factor alone', { factors: [APP], flag: false }],
  ])('asks for the code because of %s', async (_name, account) => {
    Object.assign(server, account);
    expect(await settings()).toEqual({ status: 400, error: 'api.password.codeRequired' });
    expect(server.password).toBe('old');
  });

  it.each(['flag', 'factors'])('stops before it asks anything when the step "%s" gets no answer', async (down) => {
    server.down = down;
    for (const code of ['', TOTP, RECOVERY]) expect(await settings(code)).toEqual(LATER_SETTINGS);
    expect(server.done).not.toContain('current password');
    expectUntouched();
  });

  it.each([
    ['current password', TOTP],
    ['code', TOTP],
    ['recovery code', RECOVERY],
    ['password', TOTP],
    ['password', RECOVERY],
  ])('stops when the step "%s" gets no answer', async (down, code) => {
    server.down = down;
    expect(await settings(code)).toEqual(LATER_SETTINGS);
    expectUntouched();
  });

  it('says which entry is wrong', async () => {
    server.refused = { 'current password': 400 };
    expect((await settings(TOTP)).error).toBe('api.password.currentInvalid');
    server.refused = { code: 422 };
    expect((await settings(TOTP)).error).toBe('api.password.codeInvalid');
    server.codeUnused = false;
    expect((await settings(RECOVERY)).error).toBe('api.mfa.recoveryInvalid');
    expect(server.password).toBe('old');
  });

  it('needs the service client', async () => {
    server.service = false;
    expect(await settings()).toEqual(LATER_SETTINGS);
  });
});

describe('one of the last five passwords', () => {
  it.each([TOTP, RECOVERY])('is not taken again by a reset, and the code %s stays', async (code) => {
    server.used = true;
    expect(await reset(code)).toEqual({ status: 400, error: 'passwordUsed' });
    expectUntouched();
    server.used = undefined;
    expect(await reset(code)).toEqual(LATER_RESET);
    expectUntouched();
    expect(server.noted).toEqual([]);
  });

  it('is not taken again in the settings, before a code is used up', async () => {
    server.used = true;
    expect((await settings(RECOVERY)).status).toBe(400);
    expect(server.done).not.toContain('recovery code');
    server.used = undefined;
    expect(await settings(RECOVERY)).toEqual(LATER_SETTINGS);
    expectUntouched();
  });

  it('is noted once it is set, the present one first', async () => {
    await settings(TOTP);
    expect(server.noted).toEqual(['first the old password', NEW]);
    server.noted = [];
    await reset(RECOVERY);
    expect(server.noted).toEqual([NEW]);
  });

  it('is asked only after the second factor', async () => {
    server.used = true;
    expect(await reset()).toEqual({ status: 401, error: 'mfaRequired' });
  });
});

describe('signing in with a recovery code', () => {
  const signIn = (code: string) => send(confirm, '/api/auth/mfa/challenge', { code, type: code === TOTP ? 'totp' : 'recovery' });
  const LATER = { status: 503, error: 'api.serverError' };

  it('takes the factor off', async () => {
    expect((await signIn(RECOVERY)).status).toBe(200);
    expect({ factors: server.factors, flag: server.flag, unused: server.codeUnused }).toEqual({ factors: [], flag: false, unused: false });
  });

  it.each(['recovery code', 'factors', 'remove app'])('keeps code and factor when the step "%s" gets no answer', async (down) => {
    server.down = down;
    expect(await signIn(RECOVERY)).toEqual(LATER);
    expectUntouched();
  });

  it('goes on when only the answer to the removal got lost', async () => {
    server.lost = 'remove app';
    expect((await signIn(RECOVERY)).status).toBe(200);
    expect(server.flag).toBe(false);
  });

  it('refuses a used code, and never calls missing answers a wrong code', async () => {
    server.codeUnused = false;
    expect(await signIn(RECOVERY)).toEqual({ status: 400, error: 'api.mfa.recoveryInvalid' });
    expect((await signIn(TOTP)).status).toBe(200);
    server.refused = { code: 422 };
    expect(await signIn(TOTP)).toEqual({ status: 400, error: 'api.mfa.codeInvalid' });
    for (const down of ['own factors', 'code']) {
      Object.assign(server, { down, refused: {} });
      expect(await signIn(TOTP)).toEqual(LATER);
    }
  });
});

describe('the mails about a new password', () => {
  // The service writes about a password the account sets itself, never about one the server sets
  it('come from here only when the server set it', async () => {
    expect((await reset(TOTP)).status).toBe(200);
    expect(server.mails).toEqual([]);
  });

  it('name the password, and the second factor only when it is off', async () => {
    expect((await reset(RECOVERY)).status).toBe(200);
    expect(server.mails).toEqual(['passwordChanged', 'mfaRecovered']);
  });

  it('are sent also when the second factor stays', async () => {
    server.down = 'remove app';
    expect((await reset(RECOVERY)).status).toBe(200);
    expect(server.mails).toEqual(['passwordChanged']);
  });

  it('are not sent when nothing changed', async () => {
    server.down = 'password';
    expect((await reset(RECOVERY)).status).toBe(503);
    expect(server.mails).toEqual([]);
  });
});
