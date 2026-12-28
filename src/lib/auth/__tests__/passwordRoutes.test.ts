/**
 * The two routes that set a new login password (settings, reset with the
 * recovery seed): what they do when one of their steps gets no answer. Every
 * step has a name in `STEPS`; the server below fails exactly the named one.
 */
import type { APIContext } from 'astro';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as complete } from '../../../pages/api/auth/seed-reset/complete';
import { POST as change } from '../../../pages/api/user/password';
import { sha256Hex } from '../seedReset';

const server = vi.hoisted(() => ({
  /** Step that gets no answer */
  down: '',
  /** Step the service refuses, with the status it answers */
  refused: {} as Record<string, number>,
  factors: [] as { id: string; status: string; factor_type: string }[],
  flag: false,
  codeUnused: true,
  password: 'old',
  done: [] as string[],
  service: true,
}));

vi.mock('../../mail/security', () => ({ sendSecurityMail: async () => undefined }));
vi.mock('../devices', () => ({ noteSignIn: async () => undefined }));
vi.mock('../../mfa/recoveryCodes', () => ({ hashRecoveryCode: async (code: string) => `hash of ${code}` }));

/** The answer of a step: its error, or what `run` gives */
const step = vi.hoisted(() => <T,>(name: string, run: () => T) => {
  server.done.push(name);
  if (server.down === name) return { data: null, error: { status: 503, code: 'unavailable' } };
  if (server.refused[name]) return { data: null, error: { status: server.refused[name], code: 'refused' } };
  return { data: run(), error: null };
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
      if (table === 'user_recovery_codes') {
        const chain = query(() => step('recovery code', () => (claimCode() ? [{ id: 'code' }] : [])));
        chain.maybeSingle = async () => step('recovery code', () => (claimCode() ? { id: 'code' } : null));
        return chain;
      }
      return query(() => step('write flag', () => { if ('mfa_enabled' in row) server.flag = row.mfa_enabled === true; }));
    },
  });
  const session = {
    auth: {
      getUser: async () => ({ data: { user: USER }, error: null }),
      verifyOtp: async () => step('sign in', () => ({})),
      signOut: async ({ scope }: { scope: string }) => step(`sign out ${scope}`, () => null),
      updateUser: async () => step('password', () => void (server.password = 'new')),
      mfa: { challengeAndVerify: async () => step('code', () => ({})) },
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
                updateUserById: async () => step('metadata', () => ({})),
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
const TOTP = '123456';

async function send(route: typeof complete, path: string, body: object) {
  const { createSupabaseServerClient } = await import('../../supabase');
  const url = new URL(path, 'https://realm.example');
  const request = new Request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const context = { request, url, locals: { locale: 'en', t: (key: string) => key, supabase: createSupabaseServerClient({} as APIContext) } } as unknown as APIContext;
  const response = await route(context);
  const answer = (await response.json()) as { error?: string; success?: boolean };
  return { status: response.status, error: answer.error };
}
const reset = (mfaCode?: string) =>
  send(complete, '/api/auth/seed-reset/complete', { challengeId: '0190a000-0000-7000-8000-000000000001', proof: PROOF, password: 'a new password', confirmPassword: 'a new password', mfaCode });
const settings = (totpCode = '') =>
  send(change, '/api/user/password', { currentPassword: 'the old password', newPassword: 'a new password', confirmNewPassword: 'a new password', totpCode });

const LATER_RESET = { status: 503, error: 'tryLater' };
const LATER_SETTINGS = { status: 503, error: 'Something went wrong on the server. Please try again later.' };

beforeEach(() => {
  Object.assign(server, { down: '', refused: {}, factors: [APP], flag: true, codeUnused: true, password: 'old', done: [], service: true });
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

  it.each(['recovery code', 'write flag', 'remove half', 'remove app'])('keeps the recovery code when the step "%s" gets no answer', async (down) => {
    Object.assign(server, { down, factors: [APP, HALF] });
    expect(await reset(RECOVERY)).toEqual(LATER_RESET);
    expectUntouched();
    expect(server.done).toContain('sign out local');
  });

  it('takes a factor that is gone already as removed', async () => {
    server.refused = { 'remove app': 404 };
    expect((await reset(RECOVERY)).status).toBe(200);
  });

  it('goes on when only the note of it fails', async () => {
    for (const down of ['metadata', 'close', 'sign out others']) {
      Object.assign(server, { down, factors: [APP], flag: true, codeUnused: true, password: 'old' });
      expect((await reset(RECOVERY)).status).toBe(200);
      expect(server.password).toBe('new');
    }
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
