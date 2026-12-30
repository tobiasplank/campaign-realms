/** The session's cookies while the sign-in service refuses to renew it: gone when the session is, kept when only too many asked. */
import type { APIContext, AstroCookies } from 'astro';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { POST as logout } from '../../../pages/api/auth/logout';
import { isUnclear } from '../sessionEnd';
import { STAY_COOKIE, STAY_SECONDS } from '../stayCookie';
import { createSupabaseServerClient, extendSessionCookies, keepSessionCookies, sentAccessToken } from '../../supabase';

const NAME = 'sb-realm-auth-token';
let answer: { status: number; body: object | string; type?: string };
let written: Record<string, string>;
let options: Record<string, unknown>[];
let asked: string[];

beforeEach(() => {
  vi.stubEnv('PUBLIC_SUPABASE_URL', 'https://realm.example');
  vi.stubEnv('PUBLIC_SUPABASE_ANON_KEY', 'anon');
  asked = [];
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(url.split('/').at(-1) ?? '');
    if (answer.status === 0) throw new TypeError('unreachable');
    return new Response(typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body), { status: answer.status, headers: { 'Content-Type': answer.type ?? 'application/json' } });
  });
  written = {};
  options = [];
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

/** A browser with a session that has to be renewed; long ones come in two pieces */
function browser(expiresAt = 1) {
  const user = { id: 'mira', aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
  const value = `base64-${Buffer.from(JSON.stringify({ access_token: 'a.b.c', refresh_token: 'old', token_type: 'bearer', expires_in: 3600, expires_at: expiresAt, user })).toString('base64url')}`;
  const cookies = {
    get: (name: string) => (name in written ? { value: written[name] } : undefined),
    has: (name: string) => Boolean(written[name]),
    set: (name: string, to: string, how: Record<string, unknown>) => {
      written[name] = to;
      options.push(how);
    },
    delete: (name: string) => void (written[name] = ''),
  } as unknown as AstroCookies;
  const request = new Request('https://realm.example/', { method: 'POST', headers: { Accept: 'application/json', Cookie: `theme=dark; ${NAME}.0=${value.slice(0, 60)}; ${NAME}.1=${value.slice(60)}` } });
  return { cookies, request, sent: { [`${NAME}.0`]: value.slice(0, 60), [`${NAME}.1`]: value.slice(60) } };
}

const gone = { [`${NAME}.0`]: '', [`${NAME}.1`]: '' };

it('takes them off when the session is refused', async () => {
  answer = { status: 400, body: { error_code: 'refresh_token_not_found', msg: 'gone' } };
  const { error } = await createSupabaseServerClient(browser()).auth.getUser();
  expect(error?.status).toBe(400);
  expect(written).toEqual(gone);
});

it.each([429, 409])('leaves them to the page when the service answers %i', async (status) => {
  answer = { status, body: { error_code: 'later', msg: 'later' } };
  const context = browser();
  const { error } = await createSupabaseServerClient(context).auth.getUser();
  expect(isUnclear(error)).toBe(true);
  keepSessionCookies(context);
  expect(written).toEqual(context.sent);
});

it.each([
  ['until the browser closes', false, undefined],
  ['for 30 days when the member stays signed in', true, STAY_SECONDS],
])('renews a sign-in and stores it for the server alone, %s', async (_how, stays, maxAge) => {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const user = { id: 'mira', aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
  answer = { status: 200, body: { access_token: `${part({ alg: 'HS256' })}.${part({ sub: 'mira', exp })}.${part({})}`, refresh_token: 'new', token_type: 'bearer', expires_in: 3600, expires_at: exp, user, ...user } };
  const context = browser();
  if (stays) written[STAY_COOKIE] = '1';
  const { data, error } = await createSupabaseServerClient(context).auth.getUser();
  delete written[STAY_COOKIE];
  expect([error, data.user?.id]).toEqual([null, 'mira']);
  const stored = Object.entries(written).filter(([, value]) => value);
  expect(Buffer.from(stored.map(([, value]) => value).join('').replace('base64-', ''), 'base64url').toString()).toContain('"refresh_token":"new"');
  expect(options.length).toBeGreaterThan(0);
  for (const how of options) expect(how).toMatchObject({ httpOnly: true, path: '/', sameSite: 'lax' });
  // Removing leftovers has a lifetime of its own, 0
  expect([...new Set(options.map((how) => how.maxAge).filter((age) => age !== 0))]).toEqual([maxAge]);
});

it.each([503, 0])('gives up renewing after a few seconds, not after half a minute (%i)', async (status) => {
  vi.useFakeTimers();
  answer = { status, body: {} };
  const start = Date.now();
  const asked = createSupabaseServerClient(browser()).auth.getUser().then(({ error }) => ({ error, after: Date.now() - start }));
  await vi.advanceTimersByTimeAsync(40_000);
  const { error, after } = await asked;
  vi.useRealTimers();
  expect(isUnclear(error)).toBe(true);
  expect(after).toBeLessThan(8_000);
});

it('does not wait for long when the service holds the question who is signed in', async () => {
  const waits = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(AbortSignal.abort());
  vi.stubGlobal('fetch', (_: string, init: RequestInit) => new Promise((_answer, fail) => init.signal?.aborted && fail(init.signal.reason)));
  const context = browser(Math.floor(Date.now() / 1000) + 3600);
  const { error } = await createSupabaseServerClient(context).auth.getUser();
  expect(isUnclear(error)).toBe(true);
  expect(waits).toHaveBeenCalledWith(8_000);
  expect(written).toEqual({});
  waits.mockRestore();
});

it.each([429, 400, 200])('takes them off at the sign-out, also when renewing answers %i', async (status) => {
  answer = { status, body: { error_code: 'later', msg: 'later' } };
  const context = browser();
  const supabase = createSupabaseServerClient(context);
  await supabase.auth.getUser();
  expect((await logout({ ...context, locals: { supabase } } as unknown as APIContext)).status).toBe(200);
  // Nor does a waiting sign-in stay
  expect(written).toEqual({ ...gone, realm_code: '', realm_stay: '' });
});

it('writes a new session over them', async () => {
  answer = { status: 429, body: { error_code: 'over_request_rate_limit', msg: 'later' } };
  const client = createSupabaseServerClient(browser());
  await client.auth.getUser();
  answer = { status: 200, body: { access_token: 'x.y.z', refresh_token: 'new', token_type: 'bearer', expires_in: 3600, user: { id: 'mira' } } };
  await client.auth.signInWithPassword({ email: 'mira@example.test', password: 'the password' });
  expect(written[NAME]).toMatch(/^base64-/);
  expect(written).toMatchObject(gone);
});

it('asks once per request who is signed in, and again after the sign-in changed', async () => {
  const user = { id: 'mira', user_metadata: {} };
  answer = { status: 200, body: { access_token: 'x.y.z', refresh_token: 'new', token_type: 'bearer', expires_in: 3600, user, ...user } };
  const { auth } = createSupabaseServerClient(browser());
  const questions = () => asked.filter((path) => path === 'user').length;
  await auth.getUser();
  expect((await auth.getUser()).data.user?.id).toBe('mira');
  expect(questions()).toBe(1);
  await auth.signInWithPassword({ email: 'mira@example.test', password: 'the password' });
  await auth.getUser();
  expect(questions()).toBe(2);
});

it('keeps them after an answer that is not from the service', async () => {
  answer = { status: 404, body: '<h1>Not found</h1>', type: 'text/html' };
  const context = browser();
  expect(isUnclear((await createSupabaseServerClient(context).auth.getUser()).error)).toBe(true);
  keepSessionCookies(context);
  expect(written).toEqual(context.sent);
});

it('gives every piece of a used sign-in its full time again', () => {
  const context = browser();
  Object.assign(written, context.sent, { [STAY_COOKIE]: '1' });
  extendSessionCookies(context);
  expect(written).toEqual({ ...context.sent, [STAY_COOKIE]: '1' });
  expect(options.map((how) => how.maxAge)).toEqual([STAY_SECONDS, STAY_SECONDS]);
});

it('reads the token of a sign-in that came in pieces, and none from anything else', () => {
  expect(sentAccessToken(browser().request)).toBe('a.b.c');
  for (const Cookie of ['theme=dark', `${NAME}=base64-broken`, `${NAME}=base64-${Buffer.from('{"access_token":1}').toString('base64url')}`]) {
    expect(sentAccessToken(new Request('https://realm.example/', { headers: { Cookie } }))).toBeUndefined();
  }
});
