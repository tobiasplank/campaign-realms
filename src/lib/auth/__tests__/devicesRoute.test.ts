/** Signing out one device and renewing the recovery codes */
import type { APIContext } from 'astro';
import { beforeEach, expect, it, vi } from 'vitest';
import { POST as renew } from '../../../pages/api/auth/mfa/codes';
import { DELETE as end } from '../../../pages/api/auth/devices';

const [OWN, OTHER] = ['018f0000-0000-7000-8000-000000000001', '018f0000-0000-7000-8000-000000000002'];
const said = vi.hoisted(() => ({ own: null as string | null, ended: true as boolean | null, factor: 'app' as string | null, refusal: null as Response | null, end: vi.fn(), note: vi.fn(), close: vi.fn(), rpc: vi.fn() }));
vi.mock('../accountDevices', () => ({ endDevice: async (...given: unknown[]) => (said.end(...given), said.ended) }));
vi.mock('../accountEvents', () => ({ noteEvent: async (_: unknown, user: string, kind: string) => said.note(user, kind) }));
vi.mock('../confirmedSessions', () => ({ sessionIdOf: () => said.own }));
vi.mock('../../realtime/openStreams', () => ({ closeStreamsOf: said.close }));
vi.mock('../signInAttempt', () => ({ factorOf: async () => said.factor, refuseWithoutFreshCode: async () => said.refusal }));
vi.mock('../../supabase', () => ({ createSupabaseServiceClient: () => ({ rpc: said.rpc }) }));

const call = (route: typeof end, body: unknown, user: { id: string } | null = { id: 'mira' }) => {
  const request = new Request('https://realm.example/api', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const supabase = { auth: { getSession: async () => ({ data: { session: { access_token: 'a.b.c' } } }) } };
  return route({ request, locals: { locale: 'en', user, supabase } } as unknown as APIContext) as Promise<Response>;
};

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(said, { own: OWN, ended: true, factor: 'app', refusal: null });
  said.rpc.mockResolvedValue({ error: null });
});

it('signs out another device of the account, closes its connections and notes it', async () => {
  expect((await call(end, { id: OTHER })).status).toBe(200);
  expect(said.end).toHaveBeenCalledWith('mira', OTHER);
  expect(said.close).toHaveBeenCalledWith('mira');
  expect(said.note).toHaveBeenCalledWith('mira', 'deviceSignedOut');
  // Gone already: nothing to note
  Object.assign(said, { ended: false });
  expect((await call(end, { id: OTHER })).status).toBe(200);
  expect(said.note).toHaveBeenCalledTimes(1);
});

it('refuses this device, anything else than one id and visitors', async () => {
  for (const [body, status] of [[{ id: OWN }, 400], [{ id: 'x' }, 400], [{ id: OTHER, all: true }, 400], [[], 400]] as const) expect((await call(end, body)).status).toBe(status);
  expect((await call(end, { id: OTHER }, null)).status).toBe(401);
  expect(said.end).not.toHaveBeenCalled();
  Object.assign(said, { ended: null });
  expect((await call(end, { id: OTHER })).status).toBe(503);
});

it('gives new recovery codes only to accounts with an app and after its code', async () => {
  const answer = await call(renew, {});
  const { recoveryCodes } = (await answer.json()) as { recoveryCodes: string[] };
  expect([answer.status, new Set(recoveryCodes).size]).toEqual([200, 8]);
  // Only digests are stored
  expect(JSON.stringify(said.rpc.mock.calls)).not.toContain(recoveryCodes[0]);
  expect(said.note).toHaveBeenCalledWith('mira', 'recoveryCodesRenewed');
  said.rpc.mockClear();
  Object.assign(said, { refusal: new Response('{}', { status: 403 }) });
  expect((await call(renew, {})).status).toBe(403);
  Object.assign(said, { refusal: null, factor: 'mail' });
  expect((await call(renew, {})).status).toBe(400);
  expect((await call(renew, {}, null)).status).toBe(401);
  expect(said.rpc).not.toHaveBeenCalled();
});
