/** Sign-up, the reset link and another confirmation mail: one answer for every address, after the same time. */
import type { APIContext } from 'astro';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as forgot } from '../../../pages/api/auth/forgot';
import { POST as register } from '../../../pages/api/auth/register';
import { POST as resend } from '../../../pages/api/auth/resend';
import { ANSWER_AFTER_MS, answerAfter } from '../sameAnswer';
import { loadCommonWords } from '../passwordRules';

vi.mock('../../supabase', () => ({ createSupabaseServiceClient: () => null }));
vi.mock('../../settings', () => ({ getSystemSettings: async () => ({ auth_enabled: true, registration_open: true }) }));

type Outcome = { data: { user: unknown; session: unknown }; error: { status: number; code: string; message: string } | null };
const refused = (status: number, code: string, message = code): Outcome => ({ data: { user: null, session: null }, error: { status, code, message } });
const fine: Outcome = { data: { user: { id: 'new' }, session: null }, error: null };

/** What the route answers when the sign-in service answers `outcome` after `takes` ms, and when */
async function ask(route: typeof register, outcome: Outcome, takes = 10) {
  const work = () => new Promise<Outcome>((resolve) => setTimeout(() => resolve(outcome), takes));
  const names = { select: () => names, ilike: () => names, maybeSingle: async () => ({ data: null, error: null }) };
  const supabase = { auth: { signUp: work, resetPasswordForEmail: work, resend: work }, from: () => names };
  const body = route === register ? { email: 'mira@example.test', username: 'mira', password: 'vR7#mq2Zt!wK', confirmPassword: 'vR7#mq2Zt!wK', redirect: '', invite: '' } : { email: 'mira@example.test' };
  const url = new URL('http://localhost/api/auth');
  const request = new Request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const start = Date.now();
  const answer = Promise.resolve(route({ request, url, cookies: { set: () => undefined, delete: () => undefined }, locals: { supabase, locale: 'en' } } as unknown as APIContext)).then(async (response) => ({ status: response.status, body: await response.text(), after: Date.now() - start }));
  await vi.runAllTimersAsync();
  return answer;
}

const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
// Loaded before the clock is ours
await loadCommonWords();
beforeEach(() => {
  vi.useFakeTimers();
  logged.mockClear();
});
afterEach(() => vi.useRealTimers());

const OUTCOMES: [string, Outcome][] = [
  ['an account', refused(422, 'user_already_exists', 'User already registered')],
  ['an account, named by its address', refused(422, 'email_exists')],
  ['a mail a moment ago', refused(429, 'over_email_send_rate_limit', 'For security purposes, you can only request this after 40 seconds.')],
  ['a mail that could not go out', refused(500, 'unexpected_failure', 'Error sending confirmation email')],
];

describe.each([
  ['register', register],
  ['forgot', forgot],
  ['resend', resend],
])('%s', (_name, route) => {
  it.each(OUTCOMES)('answers as always: %s', async (_what, outcome) => {
    const usual = await ask(route, fine);
    expect(usual).toMatchObject({ status: 200, after: ANSWER_AFTER_MS });
    expect(logged).not.toHaveBeenCalled();
    expect(await ask(route, outcome)).toEqual(usual);
    expect(logged).toHaveBeenCalledOnce();
    expect(JSON.stringify(logged.mock.calls)).not.toContain('mira');
  });

  it('answers in time when the mail takes long, and logs what fails afterwards', async () => {
    const usual = await ask(route, fine);
    expect(await ask(route, fine, 9_000)).toEqual(usual);
    expect(logged).not.toHaveBeenCalled();
    expect(await ask(route, refused(500, 'unexpected_failure'), 9_000)).toEqual(usual);
    expect(logged).toHaveBeenCalledOnce();
  });
});

describe('register', () => {
  it('still says what holds for every address', async () => {
    expect(await ask(register, refused(429, 'over_request_rate_limit'))).toMatchObject({ status: 429, body: '{"error":"rateLimited"}' });
    expect(await ask(register, refused(403, 'hook', 'registration_invite_required'))).toMatchObject({ status: 403, body: '{"error":"registrationInviteInvalid"}' });
  });
});

describe('answerAfter', () => {
  it('gives a thrown error as an answer', async () => {
    const work = answerAfter(Promise.reject(new Error('gone')), () => undefined, 5);
    await vi.runAllTimersAsync();
    expect(await work).toEqual({ error: new Error('gone') });
  });
});
