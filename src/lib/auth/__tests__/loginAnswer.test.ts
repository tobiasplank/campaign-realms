/** POST /api/auth/login: who is refused learns nothing about the account (plan documentation/20261225_plan_account_deletion.md) */
import type { APIContext } from 'astro';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { POST } from '../../../pages/api/auth/login';

const EMAIL = 'member@example.test';

vi.mock('../../settings', () => ({ getSystemSettings: async () => ({ password_auth_allowed: true, auth_enabled: true }) }));
const service = vi.hoisted(() => ({ answer: async (_password: string): Promise<{ code: string; status: number }> => ({ code: '', status: 400 }) }));
vi.mock('../guessLimit', () => ({ visitorOf: async () => null, takeGuess: () => ({ refused: null, right: () => undefined, unchecked: () => undefined }) }));
vi.mock('../../supabase', () => ({
  createSupabaseAnonClient: () => ({ auth: { signInWithPassword: async ({ password }: { password: string }) => ({ data: { user: null, session: null }, error: await service.answer(password) }) } }),
  createSupabaseServiceClient: () => ({ rpc: (_name: string, { p_identifier }: { p_identifier: string }) => ({ maybeSingle: async () => ({ data: p_identifier === 'member' ? { email: 'member@example.test' } : null, error: null }) }) }),
}));

/** `sending`: how long the body is held back, `checking`: how long the sign-in service takes */
async function signIn(identifier: string, code: string, { sending = 0, checking = 0 } = {}) {
  const wait = (ms: number) => (ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : null);
  // Several sign-ins run at once: each finds its own answer by its password
  const before = service.answer;
  const own = `wrong password ${code}`;
  service.answer = async (password) => (password === own ? (await wait(checking), { code, status: 400 }) : before(password));
  const request = new Request('https://realm.example/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, duplex: 'half', body: new ReadableStream({
    async start(controller) {
      await wait(sending);
      controller.enqueue(new TextEncoder().encode(JSON.stringify({ identifier, password: own })));
      controller.close();
    },
  }) } as RequestInit);
  const response = await POST({ request, cookies: { has: () => false }, locals: { locale: 'en', supabase: {} } } as unknown as APIContext);
  return { status: response.status, headers: [...response.headers], body: await response.text() };
}

afterEach(() => vi.useRealTimers());

describe('a sign-in that is refused', () => {
  it('gets one answer for a wrong password, a suspended account and an unknown name', async () => {
    const [wrong, ...others] = await Promise.all([signIn(EMAIL, 'invalid_credentials'), signIn(EMAIL, 'user_banned'), signIn('member', 'user_banned'), signIn('nobody', 'invalid_credentials')]);
    expect(wrong.status).toBe(400);
    for (const answer of others) expect(answer).toEqual(wrong);
  });

  /** When the answer comes, in steps of 50 ms */
  async function answeredAt(...how: Parameters<typeof signIn>): Promise<number> {
    vi.useFakeTimers();
    let done = false;
    const answer = signIn(...how).then(() => (done = true));
    let at = 0;
    for (; !done && at < 3000; at += 50) await vi.advanceTimersByTimeAsync(50);
    await answer;
    vi.useRealTimers();
    return at;
  }

  it('gets it after the same time, however fast the reason is found', async () => {
    expect(await answeredAt(EMAIL, 'user_banned')).toBe(500);
    expect(await answeredAt('nobody', 'invalid_credentials')).toBe(500);
    expect(await answeredAt(EMAIL, 'invalid_credentials', { checking: 70 })).toBe(500);
  });

  it('gets it no sooner when the request is sent slowly', async () => {
    expect(await answeredAt(EMAIL, 'user_banned', { sending: 600 })).toBe(1100);
    expect(await answeredAt(EMAIL, 'invalid_credentials', { sending: 600, checking: 70 })).toBe(1100);
  });

  it('gets it at the next full step when the check takes longer', async () => {
    expect(await answeredAt(EMAIL, 'invalid_credentials', { checking: 700 })).toBe(1000);
    expect(await answeredAt(EMAIL, 'user_banned', { checking: 620 })).toBe(1000);
  });
});
