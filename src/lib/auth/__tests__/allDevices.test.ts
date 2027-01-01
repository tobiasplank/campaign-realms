/**
 * Signing out counts for one device; "sign out everywhere" (signOut.test.ts), a
 * new password and a ban are the way for a lost one. The sign-in service ends the other sessions with the password
 * and refuses those of a banned account; the server ends their open streams.
 */
import type { APIContext } from 'astro';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { trackStream } from '../../realtime/openStreams';

const USER = '01a2aa57-8822-71e2-9d4f-a23a1256e1aa';
const ADMIN = '01a2aa57-8822-71e2-9d4f-a23a1256e1bb';
const done: string[] = [];
const user = { id: USER, email: 'reader@example.test' };
const client = {
  auth: {
    getUser: async () => ({ data: { user }, error: null }),
    getSession: async () => ({ data: { session: { access_token: 'a.b.c', refresh_token: 'r' } }, error: null }),
    getClaims: async () => ({ data: { claims: { amr: [{ method: 'otp', timestamp: Date.now() / 1000 }] } }, error: null }),
    signInWithPassword: async () => ({ error: null }),
    updateUser: async (change: object) => (done.push(`updateUser ${Object.keys(change).join()}`), { data: { user }, error: null }),
    admin: {
      mfa: { listFactors: async () => ({ data: { factors: [] } }) },
      updateUserById: async (id: string, change: object) => (done.push(`admin ${id} ${JSON.stringify(change)}`), { error: null }),
    },
  },
  from: () => {
    const query = { select: () => query, update: () => query, eq: () => query, is: () => query, maybeSingle: async () => ({ data: { id: USER, username: 'reader', is_admin: false, is_banned: false }, error: null }), error: null };
    return query;
  },
};
vi.mock('../../supabase', () => ({ createSupabaseServerClient: () => client, createSupabaseServiceClient: () => client, createSupabaseAnonClient: () => client }));
vi.mock('../profileFlags', () => ({ readProfileFlags: async () => ({ mfaEnabled: false }), updateProfileAsServer: async () => true }));
vi.mock('../trustedDevices', async (original) => ({ ...(await original<typeof import('../trustedDevices')>()), forgetTrust: async (id: string) => Boolean(done.push(`forget ${id}`)) }));
vi.mock('../confirmedSessions', async (original) => ({ ...(await original<typeof import('../confirmedSessions')>()), confirmSession: async () => true, readConfirmation: async () => ({ method: 'mail', at: 0 }), hasFreshCode: async () => true }));
vi.mock('../passwordHistory', () => ({ wasUsed: async () => false, noteUsed: async (_service: unknown, id: string) => void done.push(`note ${id}`), noteFirst: async () => undefined }));
vi.mock('../devices', () => ({ noteSignIn: async () => undefined }));
vi.mock('../../mail/security', () => ({ sendSecurityMail: async () => undefined }));
vi.mock('../../audit', () => ({ logAdminAction: async () => undefined, getClientIp: () => null }));
vi.mock('../admin', () => ({ BAN_FOREVER: 'forever', adminRequest: async () => ({ ok: true, db: client, userId: ADMIN }) }));

const { POST: change } = await import('../../../pages/api/user/password');
const { POST: reset } = await import('../../../pages/api/auth/reset');
const { POST: ban } = await import('../../../pages/api/admin/users/ban');

const closed = { reader: 0, other: 0 };
const forget: (() => void)[] = [];
beforeEach(() => {
  done.length = 0;
  Object.assign(closed, { reader: 0, other: 0 });
  // Two devices of the reader, one of somebody else
  forget.push(trackStream(USER, () => closed.reader++), trackStream(USER, () => closed.reader++, 'live'), trackStream(ADMIN, () => closed.other++));
});
afterEach(() => forget.splice(0).forEach((end) => end()));

const post = (body: object) =>
  ({
    request: new Request('http://localhost/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    url: new URL('http://localhost/'),
    cookies: { get: () => undefined, has: () => false, set: () => undefined, delete: () => undefined },
    locals: { supabase: client, t: (key: string) => key, locale: 'en', user },
  }) as unknown as APIContext;

describe('what ends every device of an account', () => {
  it('a new password from the settings', async () => {
    const response = (await change(post({ currentPassword: 'the old password', newPassword: 'vR7#mq2Zt!wK', confirmNewPassword: 'vR7#mq2Zt!wK', totpCode: '' }))) as Response;
    expect([response.status, done, closed]).toEqual([200, ['updateUser password', `note ${USER}`, `forget ${USER}`], { reader: 2, other: 0 }]);
  });

  it('a new password after the link in the mail', async () => {
    const response = (await reset(post({ password: 'vR7#mq2Zt!wK', confirmPassword: 'vR7#mq2Zt!wK' }))) as Response;
    expect([response.status, done, closed]).toEqual([200, ['updateUser password', `note ${USER}`, `forget ${USER}`], { reader: 2, other: 0 }]);
  });

  it('a ban', async () => {
    const response = (await ban(post({ userId: USER, reason: '' }))) as Response;
    expect([response.status, done, closed]).toEqual([200, [`admin ${USER} {"ban_duration":"forever"}`, `forget ${USER}`], { reader: 2, other: 0 }]);
  });
});
