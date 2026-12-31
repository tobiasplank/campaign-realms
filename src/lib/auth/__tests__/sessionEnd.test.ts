/** A page whose sign-in has ended drops its keys and goes to the login; nothing unclear ends it (sessionEnd.ts, crypto/sessionEnd.ts) */
import type { AstroCookies } from 'astro';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { dropSessionCookies, hasSessionCookies, keepSessionCookies } from '../../supabase';
import { ACCOUNT_HEADER } from '../accountGuard';
import { isEndedSession, isUnclear, refusesEnded, sessionStateOf, SESSION_ENDED_HEADER } from '../sessionEnd';

const ANNA = '0193a1b2-0000-7000-8000-0000000000aa';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

const UNCLEAR = [
  { name: 'AuthRetryableFetchError', status: 0 },
  { name: 'AuthRetryableFetchError', status: 503 },
  // Another request renews the same sign-in and the database is slow
  { name: 'AuthApiError', status: 409, code: 'conflict' },
  { name: 'AuthApiError', status: 429, code: 'over_request_rate_limit' },
  { name: 'AuthApiError', status: 500, code: 'unexpected_failure' },
  { name: 'AuthUnknownError' },
];

describe('isEndedSession', () => {
  it('takes only a clear answer of the sign-in service', () => {
    expect(isEndedSession({ name: 'AuthSessionMissingError', status: 400 }, true)).toBe(true);
    for (const code of ['session_not_found', 'refresh_token_not_found', 'user_not_found', 'user_banned']) expect(isEndedSession({ name: 'AuthApiError', code, status: 403 }, true)).toBe(true);
  });

  it('leaves a page alone whose sign-in ran out or whose cookies are gone', () => {
    for (const code of ['session_expired', 'refresh_token_already_used', 'bad_jwt']) expect(isEndedSession({ name: 'AuthApiError', code, status: 400 }, true)).toBe(false);
    expect(isEndedSession({ name: 'AuthSessionMissingError', status: 400 }, false)).toBe(false);
  });

  it('leaves it alone after a broken connection, a failing or a busy server', () => {
    for (const error of [null, undefined, new TypeError('fetch failed'), ...UNCLEAR]) expect(isEndedSession(error, true)).toBe(false);
  });
});

describe('isUnclear', () => {
  it('names the errors that say nothing about the sign-in', () => {
    for (const error of UNCLEAR) expect(isUnclear(error)).toBe(true);
    for (const status of [400, 401, 403]) expect(isUnclear({ status })).toBe(false);
    expect(isUnclear(null)).toBe(false);
  });
});

describe('sessionStateOf', () => {
  it('says that nobody is signed in only when that is certain', () => {
    expect(sessionStateOf(true, false, true)).toBe('signedIn');
    expect([sessionStateOf(false, true, true), sessionStateOf(false, false, false)]).toEqual(['none', 'none']);
    expect(sessionStateOf(false, false, true)).toBe('unknown');
  });
});

describe('refusedByService', () => {
  const context = (value: string) => ({ cookies: { get: () => undefined, set: vi.fn(), delete: vi.fn() } as unknown as AstroCookies, request: new Request('http://localhost/', { headers: { Cookie: `sb-127-auth-token=${value}` } }) });
  const session = `base64-${Buffer.from(JSON.stringify({ access_token: 'a.b.c', refresh_token: 'r', expires_at: 4102444800, expires_in: 3600, token_type: 'bearer', user: { id: ANNA } })).toString('base64url')}`;
  async function ask(value: string, status: number) {
    vi.stubEnv('PUBLIC_SUPABASE_URL', 'http://127.0.0.1:9');
    vi.stubEnv('PUBLIC_SUPABASE_ANON_KEY', 'anon');
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ code: status, error_code: status === 403 ? 'session_not_found' : 'unexpected_failure', msg: 'x' }, { status })));
    const { createSupabaseServerClient, refusedByService } = await import('../../supabase');
    const of = context(value);
    const { error } = await createSupabaseServerClient(of).auth.getUser();
    vi.unstubAllEnvs();
    return isEndedSession(error, refusedByService(of));
  }

  it('counts what the service answered, never a cookie nobody can read', async () => {
    expect(await ask(session, 403)).toBe(true);
    expect(await ask(session, 500)).toBe(false);
    expect(await ask('base64-broken', 403)).toBe(false);
  });
});

describe('forgetIfEnded', () => {
  async function run(answers: (() => Response)[]) {
    const { forgetIfEnded } = await import('../../crypto/sessionEnd');
    const forget = vi.fn(async () => undefined);
    const ask = vi.fn(async () => (answers.length > 1 ? answers.shift()! : answers[0])());
    await forgetIfEnded(ask, forget, async () => undefined);
    return [ask.mock.calls.length, forget.mock.calls.length];
  }
  const says = (state: string, status = 200) => () => Response.json({ state }, { status });
  const broken = () => {
    throw new TypeError('Failed to fetch');
  };

  it('removes the keys when nobody is signed in, and leaves those of a new sign-in alone', async () => {
    expect(await run([says('none')])).toEqual([1, 1]);
    expect(await run([says('signedIn')])).toEqual([1, 0]);
  });

  it('asks again while the question fails, and believes only a clear answer', async () => {
    expect(await run([broken, says('unknown'), says('none', 503), says('none')])).toEqual([4, 1]);
    expect(await run([broken, says('signedIn')])).toEqual([2, 0]);
    for (const never of [broken, says('unknown'), () => Response.json(null)]) expect(await run([never])).toEqual([5, 0]);
  });
});

describe('refusesEnded', () => {
  it('answers pages that name their account, and only for the interface', () => {
    expect(refusesEnded('/api/campaigns/x/keys', ANNA, true)).toBe(true);
    expect(refusesEnded('/api/campaigns/x/keys', ANNA, false)).toBe(false);
    expect(refusesEnded('/api/campaigns/x/keys', null, true)).toBe(false);
    for (const path of ['/campaigns', '/api/auth/logout', '/api/auth/login', '/api/bug-reports']) expect(refusesEnded(path, ANNA, true)).toBe(false);
  });
});

/** The modules keep what happened to the page, so every test gets its own */
async function page(answer: () => Promise<Response>) {
  const heard = vi.fn();
  const send = vi.fn<typeof fetch>(answer);
  const target = new EventTarget();
  vi.stubGlobal('window', target);
  vi.stubGlobal('fetch', send);
  const end = await import('../../crypto/sessionEnd');
  target.addEventListener(end.SESSION_ENDED_EVENT, heard);
  const { cryptoMemoryStore: store } = await import('../../crypto/memoryStore');
  const { apiFetch } = await import('../../api/request');
  const noKeys = { x25519PrivateKey: '', mlkemSecretKey: '' } as never;
  store.setIdentity(ANNA, noKeys, noKeys);
  return { heard, send, store, apiFetch, end };
}

describe('a page whose sign-in has ended', () => {
  it('drops its keys once and sends nothing more', async () => {
    const { heard, send, store, apiFetch, end } = await page(async () => new Response('{}', { status: 401, headers: { [SESSION_ENDED_HEADER]: '1' } }));
    await Promise.all([apiFetch('/api/x'), apiFetch('/api/y')]);
    expect(new Headers(send.mock.calls[0]?.[1]?.headers).get(ACCOUNT_HEADER)).toBe(ANNA);
    expect([end.hasSessionEnded(), store.isUnlocked()]).toEqual([true, false]);
    expect((await apiFetch('/api/x', { method: 'POST' })).status).toBe(401);
    expect(send).toHaveBeenCalledTimes(2);
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('stays as it is after any other refusal or a failing server', async () => {
    for (const status of [401, 403, 429, 500, 503]) {
      vi.resetModules();
      const { heard, store, apiFetch } = await page(async () => new Response('{}', { status }));
      await apiFetch('/api/x');
      expect([status, store.isUnlocked(), heard.mock.calls.length]).toEqual([status, true, 0]);
    }
  });

  it('stays as it is without a connection', async () => {
    const { store, apiFetch, end } = await page(async () => { throw new TypeError('Failed to fetch'); });
    await expect(apiFetch('/api/x')).rejects.toThrow();
    expect([store.isUnlocked(), end.hasSessionEnded()]).toEqual([true, false]);
  });
});

describe('a page whose keys are locked', () => {
  it('names the account it was rendered for and leaves as well', async () => {
    vi.stubGlobal('document', { documentElement: { dataset: { account: ANNA } } });
    const { heard, send, store, apiFetch } = await page(async () => new Response('{}', { status: 401, headers: { [SESSION_ENDED_HEADER]: '1' } }));
    store.lock();
    await apiFetch('/api/x');
    expect(new Headers(send.mock.calls[0]?.[1]?.headers).get(ACCOUNT_HEADER)).toBe(ANNA);
    expect(heard).toHaveBeenCalledTimes(1);
  });
});

describe('the other tabs of the browser', () => {
  it('leave as well, also those that were locked', async () => {
    const channels: { onmessage: ((event: { data: unknown }) => void) | null; said: unknown[] }[] = [];
    vi.stubGlobal('BroadcastChannel', class { onmessage = null; said: unknown[] = []; constructor() { channels.push(this); } postMessage(message: unknown) { this.said.push(message); } });
    vi.stubGlobal('sessionStorage', { getItem: () => null, removeItem: () => undefined });
    const { heard, store } = await page(async () => new Response('{}'));
    const { endIdentitySession } = await import('../../crypto/identitySession');
    await endIdentitySession();
    expect(channels[0].said).toEqual([{ type: 'ended' }]);
    channels[0].onmessage?.({ data: { type: 'ended' } });
    channels[0].onmessage?.({ data: { type: 'ended' } });
    expect([store.isUnlocked(), heard.mock.calls.length]).toEqual([false, 1]);
  });

  it('stay where they are when they were opened signed out', async () => {
    const channels: { onmessage: ((event: { data: unknown }) => void) | null }[] = [];
    vi.stubGlobal('BroadcastChannel', class { onmessage = null; constructor() { channels.push(this); } postMessage() {} });
    vi.stubGlobal('sessionStorage', { getItem: () => null, removeItem: () => undefined });
    const { heard, store } = await page(async () => new Response('{}'));
    store.lock();
    await (await import('../../crypto/identitySession')).endIdentitySession();
    channels[0].onmessage?.({ data: { type: 'ended' } });
    expect(heard).not.toHaveBeenCalled();
  });
});

describe('leaveEndedPage', () => {
  async function leaving(forget: () => Promise<void>, wait?: () => Promise<void>) {
    const steps: string[] = [];
    const target = Object.assign(new EventTarget(), { location: { pathname: '/campaigns/abc', search: '?quest=1', hash: '#x', replace: (to: string) => steps.push(to) } });
    vi.stubGlobal('window', target);
    vi.stubGlobal('document', { body: { replaceChildren: () => steps.push('emptied') } });
    const { leaveEndedPage } = await import('../../crypto/sessionEnd');
    await leaveEndedPage(async () => { steps.push('forgets'); await forget(); }, wait ?? (() => new Promise(() => undefined)));
    return steps;
  }
  const expected = ['emptied', 'forgets', `/login?redirect=${encodeURIComponent('/campaigns/abc?quest=1#x')}`];

  it('takes the content away, forgets the stored keys and goes to the login', async () => {
    expect(await leaving(async () => undefined)).toEqual(expected);
  });

  it('leaves also when the storage fails or never answers', async () => {
    expect(await leaving(async () => { throw new Error('storage'); })).toEqual(expected);
    expect(await leaving(() => new Promise(() => undefined), async () => undefined)).toEqual(expected);
  });
});

describe('keepSessionCookies', () => {
  const request = new Request('http://localhost/', { headers: { Cookie: 'sb-local-auth-token.0=a; sb-local-auth-token.1=b; sb-local-auth-token-code-verifier=c; preferred_locale=de' } });
  function jar(now: Record<string, string>) {
    const set = vi.fn();
    const remove = vi.fn();
    return { set, remove, cookies: { get: (name: string) => (now[name] === undefined ? undefined : { value: now[name] }), has: () => false, set, delete: remove } as unknown as AstroCookies };
  }

  it('puts back only the session cookies that were removed', () => {
    const { cookies, set } = jar({ 'sb-local-auth-token.0': '', 'sb-local-auth-token.1': 'b' });
    keepSessionCookies({ cookies, request });
    expect(set.mock.calls.map(([name, value]) => [name, value])).toEqual([['sb-local-auth-token.0', 'a']]);
    expect(set.mock.calls[0]?.[2]).toMatchObject({ path: '/', httpOnly: true, sameSite: 'lax' });
  });

  it('never mixes old cookies into a sign-in that was just renewed', () => {
    const renewed: Record<string, string>[] = [{ 'sb-local-auth-token.0': 'new', 'sb-local-auth-token.1': '' }, { 'sb-local-auth-token': 'new' }];
    for (const now of renewed) {
      const { cookies, set } = jar(now);
      keepSessionCookies({ cookies, request });
      expect(set).not.toHaveBeenCalled();
    }
  });

  it('knows whether a sign-in was sent, and removes nothing else', () => {
    const { cookies, remove } = jar({});
    dropSessionCookies({ cookies, request });
    expect(remove.mock.calls.map(([name]) => name)).toEqual(['sb-local-auth-token.0', 'sb-local-auth-token.1']);
    expect([hasSessionCookies(request), hasSessionCookies(new Request('http://localhost/', { headers: { Cookie: 'preferred_locale=de; sb-local-auth-token-code-verifier=c' } }))]).toEqual([true, false]);
  });
});
