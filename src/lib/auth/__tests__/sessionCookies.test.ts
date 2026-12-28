/** The session's cookies while the sign-in service refuses to renew it: gone when the session is, kept when only too many asked. */
import type { APIContext, AstroCookies } from 'astro';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { POST as logout } from '../../../pages/api/auth/logout';
import { isOutage } from '../outage';
import { createSupabaseServerClient } from '../../supabase';

const NAME = 'sb-realm-auth-token';
let answer: { status: number; body: object; type?: string };
let written: Record<string, string>;
let asked: string[];

beforeEach(() => {
  vi.stubEnv('PUBLIC_SUPABASE_URL', 'https://realm.example');
  vi.stubEnv('PUBLIC_SUPABASE_ANON_KEY', 'anon');
  asked = [];
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(url.split('/').at(-1) ?? '');
    if (answer.status === 0) throw new TypeError('unreachable');
    return new Response(JSON.stringify(answer.body), { status: answer.status, headers: { 'Content-Type': answer.type ?? 'application/json' } });
  });
  written = {};
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

/** A browser with a session that has to be renewed; long ones come in two pieces */
function browser() {
  const user = { id: 'mira', aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
  const value = `base64-${Buffer.from(JSON.stringify({ access_token: 'a.b.c', refresh_token: 'old', token_type: 'bearer', expires_in: 3600, expires_at: 1, user })).toString('base64url')}`;
  const cookies = {
    set: (name: string, to: string) => void (written[name] = to),
    delete: (name: string) => void (written[name] = ''),
  } as unknown as AstroCookies;
  const request = new Request('https://realm.example/', { method: 'POST', headers: { Accept: 'application/json', Cookie: `theme=dark; ${NAME}.0=${value.slice(0, 60)}; ${NAME}.1=${value.slice(60)}` } });
  return { cookies, request };
}

const gone = { [`${NAME}.0`]: '', [`${NAME}.1`]: '' };

it('takes them off when the session is refused', async () => {
  answer = { status: 400, body: { error_code: 'refresh_token_not_found', msg: 'gone' } };
  const { error } = await createSupabaseServerClient(browser()).auth.getUser();
  expect(error?.status).toBe(400);
  expect(written).toEqual(gone);
});

it('keeps them when too many ask, however often the page asks', async () => {
  answer = { status: 429, body: { error_code: 'over_request_rate_limit', msg: 'later' } };
  const client = createSupabaseServerClient(browser());
  expect((await client.auth.getUser()).error?.status).toBe(429);
  await client.auth.getUser();
  expect(written).toEqual({});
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

it.each([429, 400, 200])('takes them off at the sign-out, also when renewing answers %i', async (status) => {
  answer = { status, body: { error_code: 'later', msg: 'later' } };
  const context = browser();
  const supabase = createSupabaseServerClient(context);
  await supabase.auth.getUser();
  expect((await logout({ ...context, locals: { supabase } } as unknown as APIContext)).status).toBe(200);
  expect(written).toEqual(gone);
});

it.each([503, 0])('gives up after a few seconds while the service is down (%i), and keeps them', async (status) => {
  vi.useFakeTimers();
  answer = { status, body: {} };
  const started = Date.now();
  const asking = createSupabaseServerClient(browser()).auth.getUser();
  await vi.runAllTimersAsync();
  expect(isOutage((await asking).error)).toBe(true);
  expect(Date.now() - started).toBeLessThan(5000);
  expect(asked.length).toBeGreaterThan(2);
  expect(written).toEqual({});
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
  answer = { status: 404, body: {}, type: 'text/html' };
  expect(isOutage((await createSupabaseServerClient(browser()).auth.getUser()).error)).toBe(true);
  expect(written).toEqual({});
});
