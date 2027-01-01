/**
 * POST /api/user/closing: what it makes of the password, a wrong one, too
 * many wrong ones and a sign-in service that does not answer, and the code it
 * asks for beside it.
 */
import type { APIContext } from 'astro';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { translate } from '../../../i18n';
import { POST } from '../../../pages/api/user/closing';

const server = vi.hoisted(() => ({
  /** Every test has an account of its own, so wrong passwords of one never count in another */
  account: 0,
  answer: null as { status: number; code: string } | null,
  asked: 0,
  begun: 0,
  factors: [] as { id: string; status: string; factor_type: string }[],
  /** What the session's note says */
  shown: null as string | null,
  recovery: 'claimed' as 'claimed' | 'refused',
  mailed: 0,
}));

vi.mock('../../auth/confirmedSessions', async (original) => ({
  ...(await original<typeof import('../../auth/confirmedSessions')>()),
  confirmSession: async (_service: unknown, _user: string, _token: string, method: string) => Boolean((server.shown = method)),
  hasFreshCode: async (_service: unknown, _user: string, _token: string, factor: string) => server.shown !== null && (factor === 'mail' || server.shown !== 'mail'),
}));
vi.mock('../../auth/signInAttempt', async (original) => ({
  ...(await original<typeof import('../../auth/signInAttempt')>()),
  askForCode: async () => {
    server.mailed += 1;
    return null;
  },
}));
vi.mock('../../auth/accountEvents', () => ({ noteEvent: async () => undefined }));
vi.mock('../../mfa/recoveryServer', () => ({ claimRecoveryCode: async () => ({ state: server.recovery, giveBack: async () => undefined }) }));

vi.mock('../../mail/security', () => ({ sendSecurityMail: async () => undefined }));
vi.mock('../../realtime/openStreams', () => ({ closeStreamsOf: () => undefined }));
vi.mock('../../auth/profileFlags', () => ({ readProfileFlags: async () => ({ isAdmin: false, isBanned: false, mfaEnabled: false }) }));
vi.mock('../../supabase', () => ({
  createSupabaseServerClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: `member ${server.account}`, email: 'mira@example.test', identities: [{ provider: 'email' }] } }, error: null }), getSession: async () => ({ data: { session: { access_token: 'token' } } }) },
  }),
  createSupabaseAnonClient: () => ({
    auth: {
      signInWithPassword: async () => {
        server.asked += 1;
        return { data: null, error: server.answer };
      },
      mfa: { challengeAndVerify: async ({ code }: { code: string }) => ({ error: code === '123456' ? null : { status: 422, code: 'mfa_verification_failed' } }) },
    },
  }),
  createSupabaseServiceClient: () => ({
    auth: { admin: { mfa: { listFactors: async () => ({ data: { factors: server.factors }, error: null }) } } },
    rpc: async () => {
      server.begun += 1;
      return { data: null, error: null };
    },
  }),
}));

const WRONG = { status: 400, code: 'invalid_credentials' };
const DOWN = { status: 503, code: 'unavailable' };

async function send(answer: typeof WRONG | null, check = false, code = '') {
  server.answer = answer;
  const url = new URL('https://realm.example/api/user/closing');
  const request = new Request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'a password', code, check }) });
  const response = await POST({ request, url, cookies: { get: () => undefined, has: () => false, set: () => undefined, delete: () => undefined }, locals: { locale: 'en', t: (key: Parameters<typeof translate>[1]) => translate('en', key) } } as unknown as APIContext);
  const { error, factor } = (await response.json()) as { error?: string; factor?: string };
  return { status: response.status, error, ...(factor ? { factor } : {}) };
}

const TOO_MANY = { status: 429, error: translate('en', 'auth.guard.tooManyPasswords') };
const NOT_RIGHT = { status: 403, error: translate('en', 'closing.errors.password') };
const LATER = { status: 503, error: translate('en', 'api.serverError') };

beforeEach(() => {
  Object.assign(server, { account: server.account + 1, answer: null, asked: 0, begun: 0, factors: [], shown: 'mail', recovery: 'claimed', mailed: 0 });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe('the password asked before an account closes', () => {
  it('begins with the right one, and only asks with check', async () => {
    expect(await send(null, true)).toEqual({ status: 200, error: undefined });
    expect(server.begun).toBe(0);
    expect(await send(null)).toEqual({ status: 200, error: undefined });
    expect(server.begun).toBe(1);
  });

  it('waits after ten wrong ones, with and without check', async () => {
    for (let i = 0; i < 10; i += 1) expect(await send(WRONG, i % 2 === 0)).toEqual(NOT_RIGHT);
    expect(await send(null, true)).toEqual(TOO_MANY);
    expect(await send(null)).toEqual(TOO_MANY);
    expect(server.asked).toBe(10);
    expect(server.begun).toBe(0);
  });

  it('forgets the wrong ones after a right one', async () => {
    for (let i = 0; i < 9; i += 1) await send(WRONG);
    expect((await send(null, true)).status).toBe(200);
    for (let i = 0; i < 9; i += 1) expect(await send(WRONG)).toEqual(NOT_RIGHT);
  });

  it('never calls it wrong when nobody could check it, and does not count it', async () => {
    for (let i = 0; i < 12; i += 1) expect(await send(DOWN)).toEqual(LATER);
    expect(server.begun).toBe(0);
    expect((await send(null)).status).toBe(200);
  });
});

describe('the code asked beside it', () => {
  const APP = { id: 'app', status: 'verified', factor_type: 'totp' };
  const say = (key: Parameters<typeof translate>[1], status = 400) => ({ status, error: translate('en', key) });

  it('asks accounts with an app for its code, also on a session that had one', async () => {
    Object.assign(server, { factors: [APP], shown: 'app' });
    expect(await send(null, true)).toEqual(say('closing.errors.codeRequired'));
    expect(await send(null, true, '000000')).toEqual(say('api.password.codeInvalid'));
    expect((await send(null, true, '123456')).status).toBe(200);
    expect(server.begun).toBe(0);
  });

  it('takes the code it was shown with check for the deletion itself', async () => {
    Object.assign(server, { factors: [APP], shown: null });
    expect(await send(null)).toEqual(say('closing.errors.codeRequired'));
    expect((await send(null, true, '123456')).status).toBe(200);
    expect((await send(null)).status).toBe(200);
    expect(server.begun).toBe(1);
  });

  it('takes a recovery code, but no mailed one from an account with an app', async () => {
    Object.assign(server, { factors: [APP], shown: 'mail' });
    expect(await send(null)).toEqual(say('closing.errors.codeRequired'));
    server.recovery = 'refused';
    expect(await send(null, true, 'ABCDEFGH')).toEqual(say('api.mfa.recoveryInvalid'));
    server.recovery = 'claimed';
    expect((await send(null, true, 'ABCDEFGH')).status).toBe(200);
    expect(server.shown).toBe('recovery');
    expect((await send(null)).status).toBe(200);
  });

  it('sends the others one by mail, after the password was right', async () => {
    server.shown = null;
    expect(await send(WRONG, true)).toEqual(NOT_RIGHT);
    expect(server.mailed).toBe(0);
    expect(await send(null, true)).toEqual({ ...say('closing.errors.codeSent'), factor: 'mail' });
    expect(await send(null)).toEqual({ ...say('closing.errors.codeSent'), factor: 'mail' });
    expect([server.mailed, server.begun]).toEqual([2, 0]);
  });
});
