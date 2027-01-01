/**
 * POST /api/user/closing: what it makes of the password, a wrong one, too
 * many wrong ones and a sign-in service that does not answer.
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
}));

vi.mock('../../mail/security', () => ({ sendSecurityMail: async () => undefined }));
vi.mock('../../realtime/openStreams', () => ({ closeStreamsOf: () => undefined }));
vi.mock('../../auth/profileFlags', () => ({ readProfileFlags: async () => ({ isAdmin: false, isBanned: false, mfaEnabled: false }) }));
vi.mock('../../supabase', () => ({
  createSupabaseServerClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: `member ${server.account}`, email: 'mira@example.test', identities: [{ provider: 'email' }] } }, error: null }) },
  }),
  createSupabaseAnonClient: () => ({
    auth: {
      signInWithPassword: async () => {
        server.asked += 1;
        return { data: null, error: server.answer };
      },
    },
  }),
  createSupabaseServiceClient: () => ({
    rpc: async () => {
      server.begun += 1;
      return { data: null, error: null };
    },
  }),
}));

const WRONG = { status: 400, code: 'invalid_credentials' };
const DOWN = { status: 503, code: 'unavailable' };

async function send(answer: typeof WRONG | null, check = false) {
  server.answer = answer;
  const url = new URL('https://realm.example/api/user/closing');
  const request = new Request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'a password', check }) });
  const response = await POST({ request, url, locals: { locale: 'en' } } as unknown as APIContext);
  const { error } = (await response.json()) as { error?: string };
  return { status: response.status, error };
}

const TOO_MANY = { status: 429, error: translate('en', 'auth.guard.tooManyPasswords') };
const NOT_RIGHT = { status: 403, error: translate('en', 'closing.errors.password') };
const LATER = { status: 503, error: translate('en', 'api.serverError') };

beforeEach(() => {
  Object.assign(server, { account: server.account + 1, answer: null, asked: 0, begun: 0 });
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
