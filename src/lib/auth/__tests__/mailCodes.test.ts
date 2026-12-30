/** The switch for codes by mail: who may turn it, and with what */
import type { APIContext } from 'astro';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '../../../pages/api/admin/mail-codes';

const server = vi.hoisted(() => ({ admin: true, code: '123456', down: false, switched: [] as object[], fails: false }));
vi.mock('../admin', () => ({
  adminRequest: async () =>
    server.admin
      ? { ok: true, userId: `admin ${Math.random()}`, locale: 'en', db: { rpc: async (_name: string, args: object) => (server.switched.push(args), server.fails ? { data: null, error: { code: '42501' } } : { data: '2026-12-30T12:00:00Z', error: null }) } }
      : { ok: false, response: new Response('{}', { status: 401 }) },
}));
vi.mock('../../supabase', () => ({
  createSupabaseServerClient: () => ({
    auth: {
      mfa: {
        listFactors: async () => ({ data: { totp: [{ id: 'app', status: 'verified' }] }, error: null }),
        challengeAndVerify: async ({ code }: { code: string }) => ({ error: server.down ? { status: 503 } : code === server.code ? null : { status: 422 } }),
      },
    },
  }),
}));

const send = async (body: object) => {
  const request = new Request('https://realm.example/api', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return ((await POST({ request, locals: {} } as unknown as APIContext)) as Response).status;
};
beforeEach(() => {
  Object.assign(server, { admin: true, down: false, switched: [], fails: false });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe('pausing the codes by mail', () => {
  it('needs a right code of the app at that moment', async () => {
    for (const code of ['', '000000', '12345', 'ABCD-EFGH']) expect(await send({ action: 'start', code })).toBe(400);
    server.down = true;
    expect(await send({ action: 'start', code: '123456' })).toBe(503);
    expect(server.switched).toEqual([]);
    server.down = false;
    expect(await send({ action: 'start', code: '123456' })).toBe(200);
    expect(server.switched).toMatchObject([{ p_on: true }]);
  });

  it('ends without one', async () => {
    expect(await send({ action: 'end', code: '' })).toBe(200);
    expect(server.switched).toMatchObject([{ p_on: false }]);
  });

  it('is for admins only, and never says it worked when it did not', async () => {
    server.admin = false;
    expect(await send({ action: 'start', code: '123456' })).toBe(401);
    expect(server.switched).toEqual([]);
    Object.assign(server, { admin: true, fails: true });
    expect(await send({ action: 'end' })).toBe(500);
    expect(await send({ action: 'other' })).toBe(400);
  });
});
