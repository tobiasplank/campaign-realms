/** The link in a mail about a new address: what it ends, and when (pages/api/auth/confirm.ts). */
import type { APIContext } from 'astro';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GET as confirm } from '../../../pages/api/auth/confirm';

const server = vi.hoisted(() => ({ session: null as object | null, email: 'old@example.test', pending: true, forgot: [] as string[], mails: [] as string[], user: null as { id: string } | null, before: null as string | null, ended: [] as string[] }));
vi.mock('../trustedDevices', () => ({ forgetTrust: async (id: string) => Boolean(server.forgot.push(id)) }));
vi.mock('../confirmedSessions', () => ({ confirmSession: async () => true, sessionIdOf: (token: string | undefined) => token ?? null }));
vi.mock('../accountDevices', () => ({ endDevice: async (user: string, session: string) => Boolean(server.ended.push(`${user}:${session}`)) }));
vi.mock('../devices', () => ({ noteSignIn: async () => undefined }));
vi.mock('../../mail/security', () => ({ sendSecurityMail: async (_user: unknown, _kind: string, { to }: { to: string }) => void server.mails.push(to) }));
vi.mock('../../supabase', () => ({
  createSupabaseServiceClient: () => ({
    rpc: () => ({ maybeSingle: async () => ({ data: server.pending ? { user_id: 'mira', old_email: 'old@example.test' } : null, error: null }) }),
    auth: { admin: { getUserById: async () => ({ data: { user: { id: 'mira', email: server.email } }, error: null }) } },
  }),
}));

const open = async () => {
  const url = new URL('https://realm.example/api/auth/confirm?type=email_change&token_hash=abc');
  const supabase = { auth: { getSession: async () => ({ data: { session: server.before && { access_token: server.before } } }), verifyOtp: async () => ({ data: { user: server.session && { id: 'mira' }, session: server.session }, error: null }) } };
  const response = await confirm({ url, cookies: { has: () => false }, locals: { supabase, user: server.user }, redirect: (to: string) => new Response(null, { status: 302, headers: { Location: to } }) } as unknown as APIContext);
  return response.headers.get('Location');
};

beforeEach(() => void Object.assign(server, { session: null, email: 'old@example.test', pending: true, forgot: [], mails: [], user: null, before: null, ended: [] }));
afterEach(() => vi.restoreAllMocks());

it('keeps the remembered devices after the first link, while the old address stays', async () => {
  expect(await open()).toContain('/login/address-changed?redirect=');
  expect([server.forgot, server.mails]).toEqual([[], []]);
});

it('forgets them once the new address is in force, also when nothing could be read before', async () => {
  Object.assign(server, { session: { access_token: 'a' }, email: 'new@example.test' });
  expect(await open()).toContain('emailChanged');
  expect(new Set(server.forgot)).toEqual(new Set(['mira']));
  expect(server.mails).toEqual(['old@example.test', 'new@example.test']);
  Object.assign(server, { pending: false, forgot: [] });
  await open();
  expect(server.forgot).toEqual(['mira']);
});

it('ends the sign-in the browser had before, once the link gives it a new one', async () => {
  Object.assign(server, { user: { id: 'mira' }, before: 'old' });
  await open();
  expect(server.ended).toEqual([]);
  Object.assign(server, { session: { access_token: 'new' }, email: 'new@example.test' });
  await open();
  expect(server.ended).toEqual(['mira:old']);
});

it('leaves the sign-in of another account and one that goes on alone', async () => {
  Object.assign(server, { session: { access_token: 'new' }, email: 'new@example.test', user: { id: 'jonte' }, before: 'old' });
  await open();
  Object.assign(server, { user: { id: 'mira' }, before: 'new' });
  await open();
  Object.assign(server, { user: null, before: null });
  await open();
  expect(server.ended).toEqual([]);
});
