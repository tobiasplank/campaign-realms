/** How many wrong passwords and codes are checked, and who waits then */
import { readFileSync } from 'node:fs';
import type { APIContext } from 'astro';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as confirm } from '../../../pages/api/auth/mfa/challenge';
import { POST as signIn } from '../../../pages/api/auth/login';
import { POST as turnOff } from '../../../pages/api/auth/mfa/unenroll';
import { en } from '../../../i18n/en';
import { connectionOf, GuessLimit, type GuessKind, type Visitor } from '../guessLimit';

const MINUTE = 60 * 1000;
const at = (address: string | null, device: string | null = null): Visitor => ({ address, device });

describe('GuessLimit', () => {
  let limit: GuessLimit;
  /** Makes `count` wrong tries; how many of them were checked */
  const wrong = (count: number, kind: GuessKind, account: string, visitor: (index: number) => Visitor, now = 0) =>
    Array.from({ length: count }, (_, index) => limit.take(kind, account, visitor(index), now)).filter((guess) => guess.refused === null).length;
  beforeEach(() => {
    limit = new GuessLimit();
  });

  it.each([
    ['password', 10],
    ['code', 5],
  ] as const)('lets one connection try a %s %i times in 15 minutes', (kind, tries) => {
    expect(wrong(20, kind, 'mira', () => at('192.0.2.1'))).toBe(tries);
    expect(limit.take(kind, 'mira', at('192.0.2.1'), 15 * MINUTE - 1).refused).toBe('here');
    expect(limit.take(kind, 'mira', at('192.0.2.1'), 15 * MINUTE).refused).toBeNull();
  });

  it('keeps other accounts and other connections out of it', () => {
    wrong(20, 'password', 'mira', () => at('192.0.2.1'));
    expect(limit.take('password', 'ben', at('192.0.2.1'), 0).refused).toBeNull();
    expect(limit.take('password', 'mira', at('192.0.2.2'), 0).refused).toBeNull();
  });

  it('stops one connection that goes through many accounts', () => {
    const checked = Array.from({ length: 80 }, (_, index) => limit.take('password', `name ${index}`, at('192.0.2.1'), 0)).filter((guess) => guess.refused === null).length;
    expect(checked).toBe(50);
  });

  it.each([
    ['password', 100],
    ['code', 10],
  ] as const)('stops many connections together on one account (%s: %i), but never a device the account knows', (kind, tries) => {
    expect(wrong(tries + 30, kind, 'mira', (index) => at(`192.0.2.${index}`))).toBe(tries);
    expect(limit.take(kind, 'mira', at('198.51.100.1'), 0)).toEqual({ refused: 'account' });
    expect(limit.take(kind, 'mira', at('198.51.100.1', 'phone'), 0).refused).toBeNull();
    expect(limit.take(kind, 'mira', at('198.51.100.1'), 60 * MINUTE).refused).toBeNull();
  });

  it('gives known devices a count of their own, wherever they are', () => {
    expect(wrong(20, 'password', 'mira', (index) => at(`192.0.2.${index}`, 'phone'))).toBe(10);
    expect(limit.take('password', 'mira', at('192.0.2.1', 'laptop'), 0).refused).toBeNull();
  });

  it('lets known devices in however many tries came from their connection', () => {
    wrong(80, 'password', 'mira', () => at('192.0.2.1'));
    Array.from({ length: 80 }, (_, index) => limit.take('password', `name ${index}`, at('192.0.2.1'), 0));
    expect(limit.take('password', 'ben', at('192.0.2.1'), 0).refused).toBe('here');
    expect(limit.take('password', 'mira', at('192.0.2.1', 'phone'), 0).refused).toBeNull();
  });

  it('counts per account only while no address arrives, so nobody waits for a stranger', () => {
    expect(wrong(130, 'password', 'mira', () => at(null))).toBe(100);
    expect(limit.take('password', 'ben', at(null), 0).refused).toBeNull();
  });

  it('counts tries that are still being checked, and forgets the right and the unanswered ones', () => {
    const open = Array.from({ length: 5 }, () => limit.take('code', 'mira', at('192.0.2.1'), 0));
    expect(limit.take('code', 'mira', at('192.0.2.1'), 0).refused).toBe('here');
    for (const guess of open.slice(0, 2)) if (guess.refused === null) guess.unchecked();
    expect(wrong(5, 'code', 'mira', () => at('192.0.2.1'))).toBe(2);
    if (open[2].refused === null) open[2].right();
    expect(wrong(5, 'code', 'mira', () => at('192.0.2.1'))).toBe(5);
  });

  it('a right one never clears what strangers did to the account', () => {
    wrong(99, 'password', 'mira', (index) => at(`192.0.2.${index}`));
    const own = limit.take('password', 'mira', at('198.51.100.1'), 0);
    if (own.refused === null) own.right();
    expect(wrong(5, 'password', 'mira', () => at('198.51.100.2'))).toBe(1);
  });

  it('forgets every try within an hour, also when nobody tries again', () => {
    vi.useFakeTimers();
    try {
      wrong(3, 'password', 'mira', () => at('192.0.2.1'), Date.now());
      vi.advanceTimersByTime(30 * MINUTE);
      wrong(1, 'code', 'ben', () => at('192.0.2.2'), Date.now());
      expect(limit.size).toBe(5);
      vi.advanceTimersByTime(30 * MINUTE);
      expect(limit.size).toBe(2);
      vi.advanceTimersByTime(30 * MINUTE);
      expect([limit.size, vi.getTimerCount()]).toEqual([0, 0]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('stays small when somebody makes names up', () => {
    limit = new GuessLimit(100);
    for (let index = 0; index < 1000; index += 1) limit.take('password', `name ${index}`, at(null), 0);
    expect(limit.size).toBeLessThanOrEqual(100);
  });
});

it.each([
  ['192.0.2.1', '192.0.2.1'],
  ['::ffff:192.0.2.1', '192.0.2.1'],
  ['2001:db8:1:2:3:4:5:6', '2001:db8:1:2::/64'],
  ['2001:0DB8:1:2::9', '2001:db8:1:2::/64'],
  ['2001:db8::1', '2001:db8:0:0::/64'],
  ['::1', '0:0:0:0::/64'],
  ['2001:db8:1::192.0.2.1', '2001:db8:1:0::/64'],
  ['192.0.2.1, 198.51.100.1', null],
  ['fe80::1%eth0', null],
  ['somewhere', null],
  ['', null],
  [null, null],
])('reads the connection of %s', (value, connection) => {
  expect(connectionOf(value)).toBe(connection);
});

const server = vi.hoisted(() => ({ asked: [] as string[], answer: { status: 400, code: 'invalid_credentials' } as { status: number; code: string } | null, known: false }));
vi.mock('../../mail/security', () => ({ sendSecurityMail: async () => undefined }));
vi.mock('../../settings', () => ({ getSystemSettings: async () => ({ password_auth_allowed: true, auth_enabled: true, mfa_enforced_globally: false }) }));
vi.mock('../profileFlags', () => ({ readProfileFlags: async () => ({ isAdmin: false, isBanned: false, mfaEnabled: true }), updateProfileAsServer: async () => true }));
// The second factor itself is tested in secondFactor.test.ts
vi.mock('../signInAttempt', async (original) => ({ ...(await original<typeof import('../signInAttempt')>()), openAttempt: async () => null, continueSignIn: async () => ({ step: 'in' }) }));
vi.mock('../confirmedSessions', async (original) => ({ ...(await original<typeof import('../confirmedSessions')>()), confirmSession: async () => true, hasFreshCode: async () => true }));
vi.mock('../../supabase', () => {
  const check = (what: string) => {
    server.asked.push(what);
    return { data: { user: server.answer ? null : { id: 'id of mira', email: 'mira@example.test', user_metadata: {} }, session: {} }, error: server.answer };
  };
  const factors = [{ id: 'app', status: 'verified', factor_type: 'totp' }];
  const device = { select: () => device, eq: () => device, maybeSingle: async () => ({ data: server.known ? { id: 'device' } : null, error: null }) };
  const client = {
    from: () => device,
    rpc: (_name: string, { p_identifier: name }: { p_identifier: string }) => ({
      maybeSingle: async () => ({ data: ['mira', 'mira@example.test'].includes(name.toLowerCase()) ? { id: 'id of mira', email: 'mira@example.test' } : null, error: null }),
    }),
    auth: {
      getUser: async () => ({ data: { user: { id: 'id of mira', email: 'mira@example.test', user_metadata: {}, factors } }, error: null }),
      getSession: async () => ({ data: { session: { access_token: 'a.b.c', refresh_token: 'r' } }, error: null }),
      signInWithPassword: async ({ email }: { email: string }) => check(email),
      signOut: async () => ({ error: null }),
      mfa: {
        listFactors: async () => ({ data: { totp: factors }, error: null }),
        challengeAndVerify: async () => check('code'),
        getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: 'aal2', nextLevel: 'aal2' }, error: null }),
      },
      admin: { mfa: { listFactors: async () => ({ data: { factors }, error: null }) } },
    },
  };
  return { createSupabaseServerClient: () => client, createSupabaseServiceClient: () => client, createSupabaseAnonClient: () => client };
});

it('the settings have a text for every refusal of the profile', () => {
  const route = readFileSync(new URL('../../../pages/api/user/profile.ts', import.meta.url), 'utf8');
  const known = Object.keys(en.settings.profile.errors);
  const answered = [...route.matchAll(/\bfail\((?:\w+ \? )?'(\w+)'(?: : '(\w+)')?/g)].flatMap(([, one, other]) => [one, ...(other ? [other] : [])]);
  expect(answered).toContain('tooManyPasswords');
  // This one leads to the code page instead
  expect(answered.filter((code) => !known.includes(code))).toEqual(['mfaRequired']);
});

describe('the routes', () => {
  /** Every test comes from a connection of its own */
  let table = 0;
  const send = async (route: typeof signIn, body: object, cookie?: string) => {
    const { createSupabaseServerClient } = await import('../../supabase');
    const url = new URL('https://realm.example/api');
    const headers = { 'Content-Type': 'application/json', 'CF-Connecting-IP': `203.0.113.${table}`, 'X-Forwarded-For': `10.0.0.${Math.floor(Math.random() * 250)}` };
    const request = new Request(url, { method: 'POST', headers, body: JSON.stringify(body) });
    const cookies = { get: () => (cookie ? { value: cookie } : undefined), has: () => Boolean(cookie), set: () => undefined, delete: () => undefined };
    const response = await route({ request, url, cookies, locals: { locale: 'en', t: (key: string) => key, supabase: createSupabaseServerClient({} as APIContext) } } as unknown as APIContext);
    return { status: response.status, error: ((await response.json()) as { error?: string }).error };
  };
  beforeEach(() => {
    table += 1;
    // A refused sign-in waits for the next half second: here it is always almost over
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => (now += 499));
    Object.assign(server, { asked: [], answer: { status: 400, code: 'invalid_credentials' }, known: false });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it('checks no password any more after ten wrong ones, however it is spelled, and says how to go on', async () => {
    for (let index = 0; index < 10; index += 1) expect(await send(signIn, { identifier: index % 2 ? 'Mira' : ' mira ', password: 'x' })).toEqual({ status: 400, error: 'invalidCredentials' });
    server.answer = null;
    expect(await send(signIn, { identifier: 'MIRA', password: 'the right one' })).toEqual({ status: 429, error: 'tooManyPasswords' });
    expect(server.asked).toHaveLength(10);
  });

  it('never tells that a name and an address belong together', async () => {
    for (let index = 0; index < 11; index += 1) await send(signIn, { identifier: 'mira', password: 'x' });
    expect(await send(signIn, { identifier: 'mira@example.test', password: 'x' })).toEqual({ status: 400, error: 'invalidCredentials' });
  });

  it('signs in with the spelling it counts', async () => {
    // Other services fold these letters to a plain i and k
    await send(signIn, { identifier: 'M\u0130RA@example.test', password: 'x' });
    await send(signIn, { identifier: 'mi\u212Aa@example.test', password: 'x' });
    expect(server.asked).toEqual(['mi\u0307ra@example.test', 'mika@example.test']);
  });

  it('answers the same for names nobody has', async () => {
    for (let index = 0; index < 10; index += 1) expect(await send(signIn, { identifier: 'nobody', password: 'x' })).toEqual({ status: 400, error: 'invalidCredentials' });
    expect(await send(signIn, { identifier: 'nobody', password: 'x' })).toEqual({ status: 429, error: 'tooManyPasswords' });
  });

  it('lets a device the account knows go on', async () => {
    for (let index = 0; index < 11; index += 1) await send(signIn, { identifier: 'mira', password: 'x' });
    Object.assign(server, { known: true, answer: null });
    expect((await send(signIn, { identifier: 'mira@example.test', password: 'the right one' }, 'A'.repeat(43))).status).toBe(200);
  });

  it('counts nothing while the sign-in service is out of reach', async () => {
    server.answer = { status: 503, code: 'unavailable' };
    for (let index = 0; index < 12; index += 1) await send(signIn, { identifier: 'mira', password: 'x' });
    expect(server.asked).toHaveLength(12);
  });

  it('checks no code any more after five wrong ones', async () => {
    for (let index = 0; index < 5; index += 1) expect((await send(confirm, { code: '123456' })).status).toBe(400);
    server.answer = null;
    expect((await send(confirm, { code: '654321' })).status).toBe(429);
    expect(server.asked).toHaveLength(5);
  });

  it('checks no password any more in the settings after ten wrong ones', async () => {
    for (let index = 0; index < 10; index += 1) expect((await send(turnOff, { password: 'x' })).status).toBe(403);
    expect((await send(turnOff, { password: 'x' })).status).toBe(429);
    expect(server.asked).toHaveLength(10);
  });
});
