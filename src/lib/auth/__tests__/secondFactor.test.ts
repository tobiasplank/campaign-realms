/**
 * Signing in with a second factor, through the routes themselves: when the
 * browser gets its session and how long it keeps it, which code and which
 * remembered device count, and what ends a device. The database functions stand here in short; the real
 * ones are checked by scripts/db-roles.sql.
 */
import { readdirSync, readFileSync } from 'node:fs';
import type { APIContext, APIRoute } from 'astro';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as logIn } from '../../../pages/api/auth/login';
import { POST as logOut } from '../../../pages/api/auth/logout';
import { POST as answer } from '../../../pages/api/auth/mfa/challenge';
import { POST as sendAgain } from '../../../pages/api/auth/mfa/send';
import { codeStep } from '../codeStep';
import { hasFreshCode } from '../confirmedSessions';
import { refuseWithoutFreshCode } from '../signInAttempt';
import { createSupabaseServiceClient } from '../../supabase';
import { forgetTrust } from '../trustedDevices';
import type { SessionAssurance } from '../mfaGate';

interface Attempt { user_id: string; session_id: string; needs: string; secret_hash: string; code_hashes: string[]; mailed_at: string[]; created_at: string; sealed_session: string | null; tries: number; finished_at: string | null }
type Row = Record<string, unknown>;

const db = vi.hoisted(() => ({
  attempts: [] as Attempt[],
  tables: { trusted_devices: [], confirmed_sessions: [], mail_code_pauses: [], account_devices: [] } as Record<string, Row[]>,
  factors: [] as { id: string; status: string; factor_type: string }[],
  mails: [] as { to: string; text: string }[],
  mailWorks: true,
  factorsFail: false,
  mailsLeft: 20,
  unsent: 0,
  sessions: 0,
  ended: [] as string[],
}));
const MIRA = vi.hoisted(() => ({ id: '0190a000-0000-7000-8000-000000000001', email: 'mira@example.test', user_metadata: {}, created_at: '2026-01-01T00:00:00Z' }));

vi.mock('../../mail/send', () => ({ sendMail: async (mail: { to: string; text: string }) => { if (db.mailWorks) db.mails.push(mail); return db.mailWorks; } }));
vi.mock('../../settings', () => ({ getSystemSettings: async () => ({ password_auth_allowed: true, auth_enabled: true }) }));
vi.mock('../passwordHistory', () => ({ noteFirst: async () => undefined }));
vi.mock('../profileFlags', () => ({ readProfileFlags: async () => ({ isAdmin: false, isBanned: false, mfaEnabled: false }), updateProfileAsServer: async () => true }));
vi.mock('../guessLimit', () => ({ takeGuess: () => ({ refused: null, right: () => undefined, unchecked: () => undefined }), visitorOf: async () => ({ address: null, device: null }) }));
vi.mock('../../supabase', () => {
  const tokenOf = (id: string) => ({ access_token: `a.${Buffer.from(JSON.stringify({ session_id: id })).toString('base64url')}.c`, refresh_token: `renew ${id}` });
  const fresh = () => tokenOf(`0190a000-0000-7000-8000-0000000001${String((db.sessions += 1)).padStart(2, '0')}`);
  const mfa = {
    listFactors: async () => ({ data: { totp: db.factors }, error: null }),
    challengeAndVerify: async ({ code }: { code: string }) => ({ error: code === '123456' ? null : { status: 422, code: 'mfa_verification_failed' } }),
  };
  /** Enough of a query for the few the routes send */
  const query = (table: string) => {
    const tests: ((row: Row) => boolean)[] = [];
    let change: Row | null = null;
    const rows = () => (table === 'sign_in_attempts' ? (db.attempts as unknown as Row[]) : db.tables[table]).filter((row) => tests.every((test) => test(row)));
    const run = () => {
      const found = rows();
      const read = found.map((row) => ({ ...row }));
      if (change) found.forEach((row) => Object.assign(row, change));
      return { data: read, error: null };
    };
    const chain: Record<string, unknown> = {
      select: () => chain,
      update: (row: Row) => ((change = row), chain),
      upsert: async (row: Row) => {
        const same = (other: Row) => (table === 'trusted_devices' ? other.user_id === row.user_id && other.secret_hash === row.secret_hash : other.session_id === row.session_id);
        db.tables[table] = [...db.tables[table].filter((other) => !same(other)), row];
        return { error: null };
      },
      eq: (key: string, value: unknown) => (tests.push((row) => row[key] === value), chain),
      is: (key: string, value: unknown) => (tests.push((row) => (row[key] ?? null) === value), chain),
      gt: (key: string, value: string) => (tests.push((row) => String(row[key]) > value), chain),
      maybeSingle: async () => ({ data: run().data[0] ?? null, error: null }),
      then: (resolve: (value: unknown) => void) => resolve(run()),
    };
    return chain;
  };
  const find = (hash: string) => db.attempts.find((attempt) => attempt.secret_hash === hash && !attempt.finished_at && attempt.tries < 5);
  const functions: Record<string, (args: Record<string, string>) => unknown> = {
    find_user_by_identifier: () => null,
    note_account_device: () => 'known',
    open_sign_in_attempt: (args) => {
      if (args.p_code_hash && db.mailsLeft-- <= 0) return 'too_many';
      if (args.p_code_hash && db.unsent >= 30) return 'unsent';
      const at = new Date().toISOString();
      db.attempts.push({ user_id: args.p_user_id, session_id: args.p_session_id, needs: args.p_code_hash ? 'mail' : 'app', secret_hash: args.p_secret_hash, code_hashes: args.p_code_hash ? [args.p_code_hash] : [], mailed_at: args.p_code_hash ? [at] : [], created_at: at, sealed_session: args.p_sealed_session ?? null, tries: 0, finished_at: null });
      return 'opened';
    },
    take_back_sign_in_code: (args) => {
      const attempt = db.attempts.find((entry) => entry.secret_hash === args.p_secret_hash && entry.code_hashes.at(-1) === args.p_code_hash);
      if (!attempt) return;
      attempt.code_hashes.pop();
      attempt.mailed_at.pop();
      db.unsent += 1;
      db.mailsLeft += 1;
    },
    add_sign_in_code: (args) => {
      const attempt = find(args.p_secret_hash);
      if (!attempt) return 'gone';
      attempt.code_hashes.push(args.p_code_hash);
      attempt.mailed_at.push(new Date().toISOString());
      return 'added';
    },
    take_sign_in_try: (args) => {
      const attempt = find(args.p_secret_hash);
      if (!attempt) return { state: 'gone' };
      const { sealed_session, user_id, session_id } = attempt;
      const state = attempt.needs === 'app' ? 'taken' : attempt.code_hashes.includes(args.p_code_hash) ? 'right' : attempt.tries >= 4 ? 'spent' : 'wrong';
      if (state !== 'right') attempt.tries += 1;
      if (state === 'right' || state === 'spent') Object.assign(attempt, { finished_at: 'now', sealed_session: null });
      return { state, user_id, session_id, sealed_session, tries_left: 5 - attempt.tries };
    },
    forget_second_factors: (args) => {
      db.tables.trusted_devices = db.tables.trusted_devices.filter((row) => row.user_id !== args.p_user_id);
      db.attempts.forEach((attempt) => Object.assign(attempt, { finished_at: 'now', sealed_session: null }));
    },
  };
  return {
    dropSessionCookies: ({ cookies }: APIContext) => cookies.delete('session'),
    createSupabaseServiceClient: () => ({
      from: query,
      rpc: (name: string, args: Record<string, string>) => {
        const result = { data: functions[name](args), error: null };
        return { ...result, maybeSingle: async () => result, then: (resolve: (value: unknown) => void) => resolve(result) };
      },
      auth: {
        admin: {
          mfa: { listFactors: async () => (db.factorsFail ? { data: null, error: { status: 503 } } : { data: { factors: db.factors }, error: null }) },
          getUserById: async () => ({ data: { user: MIRA }, error: null }),
        },
      },
    }),
    createSupabaseAnonClient: () => {
      let held: object | null = null;
      return {
        auth: {
          signInWithPassword: async () => ({ data: { user: MIRA, session: fresh() }, error: null }),
          setSession: async (tokens: object) => ((held = tokens), { data: { user: MIRA }, error: null }),
          getSession: async () => ({ data: { session: held }, error: null }),
          admin: { signOut: async (token: string) => (db.ended.push(token), { error: null }) },
          mfa,
        },
      };
    },
    createSupabaseServerClient: ({ cookies }: APIContext) => ({
      auth: {
        setSession: async (tokens: { access_token: string }) => (cookies.set('session', tokens.access_token), { data: { user: MIRA }, error: null }),
        getUser: async () => (cookies.get('session') ? { data: { user: MIRA }, error: null } : { data: { user: null }, error: { status: 400 } }),
        getSession: async () => ({ data: { session: cookies.get('session') ? { access_token: cookies.get('session')?.value, refresh_token: 'r' } : null } }),
        signOut: async () => ({ error: null }),
        mfa,
      },
    }),
  };
});

/** One browser with its cookies */
class Browser {
  readonly jar = new Map<string, string>();
  readonly options = new Map<string, Record<string, unknown>>();
  context(body: object = {}, locals: object = {}): APIContext {
    const url = new URL('https://realm.example/api');
    const cookies = {
      get: (name: string) => (this.jar.has(name) ? { value: this.jar.get(name) } : undefined),
      has: (name: string) => this.jar.has(name),
      set: (name: string, value: string, options: Record<string, unknown> = {}) => { this.jar.set(name, value); this.options.set(name, options); },
      delete: (name: string) => void this.jar.delete(name),
    };
    const request = new Request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const supabase = { auth: { getSession: async () => ({ data: { session: null } }), signOut: async () => ({ error: null }) } };
    return { url, request, cookies, locals: { locale: 'en', t: (key: string) => key, user: null, supabase, ...locals }, redirect: (to: string) => new Response(null, { status: 302, headers: { Location: to } }) } as unknown as APIContext;
  }
  async post(route: APIRoute, body: object = {}): Promise<{ status: number; text: string; body: Row }> {
    const response = (await route(this.context(body))) as Response;
    const text = await response.text();
    return { status: response.status, text, body: JSON.parse(text || '{}') as Row };
  }
  logIn = (more: object = {}) => this.post(logIn, { identifier: MIRA.email, password: 'right', ...more });
  enter = (code: string, more: object = {}) => this.post(answer, { code, ...more });
  get signedIn(): boolean {
    return this.jar.has('session');
  }
}
/** The code of the last mail, as somebody reads it */
const mailed = () => /\n\n([2-9A-Z]{4}-[2-9A-Z]{4})\n\n/.exec(db.mails.at(-1)?.text ?? '')?.[1] ?? 'no code';
const confirmedBy = () => db.tables.confirmed_sessions.at(-1)?.method;
const APP = { id: 'app', status: 'verified', factor_type: 'totp' };

beforeEach(() => {
  Object.assign(db, { attempts: [], tables: { trusted_devices: [], confirmed_sessions: [], mail_code_pauses: [], account_devices: [] }, factors: [], mails: [], mailWorks: true, factorsFail: false, mailsLeft: 20, unsent: 0, sessions: 0, ended: [] });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe('signing in without an app', () => {
  it('gives the browser a session only after the mailed code', async () => {
    const browser = new Browser();
    const { status, text } = await browser.logIn();
    expect([status, browser.signedIn, db.mails.map(({ to }) => to)]).toEqual([200, false, [MIRA.email]]);
    // Neither the code, nor the session, nor the address goes to the page
    for (const secret of [mailed(), mailed().replace('-', ''), 'renew', MIRA.email]) expect(text).not.toContain(secret);
    expect(browser.options.get('realm_code')).toMatchObject({ httpOnly: true, secure: true, sameSite: 'lax', maxAge: 600 });

    expect((await browser.enter('2222-2222')).body.error).toBe('The code is not correct. You have 4 tries left.');
    expect(browser.signedIn).toBe(false);
    const { body } = await browser.enter(` ${mailed().toLowerCase()} `);
    expect([body.success, browser.signedIn, browser.jar.has('realm_code'), confirmedBy()]).toEqual([true, true, false, 'mail']);
  });

  it('keeps the database without anything that opens the account', async () => {
    const browser = new Browser();
    await browser.logIn();
    const stored = JSON.stringify(db.attempts);
    for (const secret of [mailed(), mailed().replace('-', ''), browser.jar.get('realm_code') ?? '', 'renew']) expect(stored).not.toContain(secret);
  });

  it('takes a code only in the browser that asked, and only once', async () => {
    const [browser, other] = [new Browser(), new Browser()];
    await browser.logIn();
    const code = mailed();
    expect((await other.enter(code)).body).toMatchObject({ success: false, restart: true });
    await other.logIn();
    expect((await other.enter(code)).body.success).toBe(false);
    const secret = browser.jar.get('realm_code') ?? '';
    expect((await browser.enter(code)).body.success).toBe(true);
    other.jar.set('realm_code', secret);
    expect((await other.enter(code)).body.success).toBe(false);
    expect(other.signedIn).toBe(false);
  });

  it('ends after five wrong codes, also for the right one', async () => {
    const browser = new Browser();
    await browser.logIn();
    const code = mailed();
    const answers = [];
    for (let index = 0; index < 5; index += 1) answers.push((await browser.enter('2222-2222')).body.restart ?? false);
    expect(answers).toEqual([false, false, false, false, true]);
    expect(db.ended).toHaveLength(1);
    expect((await browser.enter(code)).body.success).toBe(false);
    expect(browser.signedIn).toBe(false);
  });

  it('counts nothing that can not be a code', async () => {
    const browser = new Browser();
    await browser.logIn();
    for (const typed of ['123456', 'ABCD-EFG', 'ABCD-EFG0', 'ABCD EFGH J']) expect((await browser.enter(typed)).body.error).toBe('auth.code.noCode');
    expect(db.attempts[0].tries).toBe(0);
  });

  it('sends another code, and both count', async () => {
    const browser = new Browser();
    await browser.logIn();
    const first = mailed();
    expect((await browser.post(sendAgain)).body.success).toBe(true);
    expect(mailed()).not.toBe(first);
    expect((await browser.enter(first)).body.success).toBe(true);
    expect((await new Browser().post(sendAgain)).body).toMatchObject({ success: false, restart: true });
  });

  it.each([
    ['no mail gets out', { mailWorks: false }, 503, 'codeMailFailed'],
    ['the account got too many', { mailsLeft: 0 }, 429, 'tooManyMails'],
    ['nobody knows its factors', { factorsFail: true }, 503, 'tryLater'],
  ])('lets nobody in when %s', async (_why, state, status, error) => {
    Object.assign(db, state);
    const browser = new Browser();
    const refused = await browser.logIn();
    expect([refused.status, refused.body.error, browser.jar.size, db.ended.length > 0]).toEqual([status, error, 0, true]);
  });

  it('counts no mail that never got out, and stops trying after thirty', async () => {
    db.mailWorks = false;
    for (let index = 0; index < 30; index += 1) expect((await new Browser().logIn()).body.error).toBe('codeMailFailed');
    expect([db.mailsLeft, db.attempts.every((attempt) => attempt.finished_at && !attempt.code_hashes.length)]).toEqual([20, true]);
    db.mailWorks = true;
    expect((await new Browser().logIn()).body.error).toBe('codeMailFailed');
    expect(db.mails).toEqual([]);
  });

  it('keeps the earlier code when another mail does not get out', async () => {
    const browser = new Browser();
    await browser.logIn();
    db.mailWorks = false;
    expect((await browser.post(sendAgain)).status).toBe(503);
    expect(db.attempts[0].code_hashes).toHaveLength(1);
    expect((await browser.enter(mailed())).body.success).toBe(true);
  });

  it('goes back to the password', async () => {
    const browser = new Browser();
    await browser.logIn();
    const secret = browser.jar.get('realm_code') ?? '';
    await browser.post(logOut);
    expect([browser.jar.size, db.ended.length]).toEqual([0, 1]);
    browser.jar.set('realm_code', secret);
    expect((await browser.enter(mailed())).body.success).toBe(false);
  });

  it('needs no code while the admins paused the mails', async () => {
    db.tables.mail_code_pauses = [{ ends_at: new Date(Date.now() + 60_000).toISOString(), ended_at: null }];
    const browser = new Browser();
    await browser.logIn();
    expect([browser.signedIn, confirmedBy(), db.mails.length]).toEqual([true, 'pause', 0]);
    db.tables.mail_code_pauses[0].ends_at = new Date(Date.now() - 1).toISOString();
    const later = new Browser();
    await later.logIn();
    expect(later.signedIn).toBe(false);
  });
});

describe('signing in with an app', () => {
  beforeEach(() => void (db.factors = [APP]));

  it('asks the app, sends no mail, and holds the session back until then', async () => {
    const browser = new Browser();
    expect((await browser.logIn()).body.codeFrom).toBe('app');
    expect((await browser.enter('000000')).status).toBe(400);
    expect([browser.signedIn, db.mails.length]).toEqual([false, 0]);
    expect((await browser.enter('123456')).body.success).toBe(true);
    expect([browser.signedIn, confirmedBy()]).toEqual([true, 'app']);
  });

  it('is never opened by a pause of the mails', async () => {
    db.tables.mail_code_pauses = [{ ends_at: new Date(Date.now() + 60_000).toISOString(), ended_at: null }];
    const browser = new Browser();
    await browser.logIn();
    expect(browser.signedIn).toBe(false);
  });
});

describe('a code shown just now', () => {
  const service = createSupabaseServiceClient();
  const token = `a.${Buffer.from(JSON.stringify({ session_id: '0190a000-0000-7000-8000-000000000199' })).toString('base64url')}.c`;
  const note = (method: string, minutes: number) => void (db.tables.confirmed_sessions = [{ session_id: '0190a000-0000-7000-8000-000000000199', user_id: MIRA.id, method, confirmed_at: new Date(Date.now() - minutes * 60_000).toISOString() }]);

  it('counts ten minutes, and only from the factor the account has', async () => {
    for (const method of ['mail', 'app', 'recovery', 'link', 'seed']) {
      note(method, 9);
      expect([method, await hasFreshCode(service, MIRA.id, token, 'mail'), await hasFreshCode(service, MIRA.id, token, 'app')]).toEqual([method, true, method === 'app']);
      note(method, 10);
      expect(await hasFreshCode(service, MIRA.id, token, 'mail')).toBe(false);
    }
    for (const method of ['mail-device', 'app-device', 'pause', 'before']) {
      note(method, 0);
      expect(await hasFreshCode(service, MIRA.id, token, 'mail')).toBe(false);
    }
  });

  it('comes from the app again for a member who is signed in', async () => {
    db.factors = [APP];
    const browser = new Browser();
    browser.jar.set('session', token);
    note('app', 60);
    const locals = { user: { id: MIRA.id }, assurance: { current: 'aal2', next: 'aal2', confirmed: null } };
    expect((await refuseWithoutFreshCode(browser.context({}, locals), 'app'))?.status).toBe(401);
    expect(await codeStep(browser.context({}, locals), '/settings')).toMatchObject({ leave: null, factor: 'app', within: true });
    expect((await browser.enter('000000')).status).toBe(400);
    expect((await browser.enter('123456')).body.success).toBe(true);
    expect([browser.jar.get('session'), browser.jar.has('realm_code')]).toEqual([token, false]);
    expect(await refuseWithoutFreshCode(browser.context({}, locals), 'app')).toBeNull();
  });

  it('is not taken from another session in the same browser', async () => {
    db.factors = [APP];
    const browser = new Browser();
    browser.jar.set('session', token);
    await refuseWithoutFreshCode(browser.context(), 'app');
    browser.jar.set('session', token.replace(/\..*\./, `.${Buffer.from(JSON.stringify({ session_id: '0190a000-0000-7000-8000-000000000198' })).toString('base64url')}.`));
    expect(await browser.enter('123456')).toMatchObject({ status: 401, body: { restart: true } });
    expect(db.tables.confirmed_sessions).toEqual([]);
  });
});

describe('the device of an assistant', () => {
  const assistant = { client: 'assistant' };
  const remembered = async () => {
    const first = new Browser();
    await first.logIn({ ...assistant, device: '' });
    return String((await first.enter(mailed(), { ...assistant, remember: 'yes' })).body.device);
  };

  it('needs the password alone for 30 days, only when the member asked for it', async () => {
    const device = await remembered();
    expect(device).toMatch(/^[\w-]{43}$/);
    expect(Date.parse(String(db.tables.trusted_devices[0].expires_at)) - Date.now()).toBeGreaterThan(30 * 24 * 60 * 60 * 1000 - 60_000);
    const next = new Browser();
    await next.logIn({ ...assistant, device });
    expect([next.signedIn, confirmedBy(), db.mails.length]).toEqual([true, 'mail-device', 1]);

    const other = new Browser();
    await other.logIn({ ...assistant, device: '' });
    expect((await other.enter(mailed(), assistant)).body).not.toHaveProperty('device');
  });

  it.each([
    ['30 days are over', () => void (db.tables.trusted_devices[0].expires_at = new Date(Date.now() - 1).toISOString())],
    ['the account forgot its devices', () => void forgetTrust(MIRA.id)],
    ['it showed another factor', () => void (db.factors = [APP])],
    ['the secret belongs to another account', () => void (db.tables.trusted_devices[0].user_id = 'ben')],
  ])('is asked again when %s', async (_why, change) => {
    const device = await remembered();
    change();
    const next = new Browser();
    await next.logIn({ ...assistant, device });
    expect(next.signedIn).toBe(false);
  });

  it('is nothing a browser can use', async () => {
    const device = await remembered();
    const page = new Browser();
    await page.logIn({ device });
    expect(page.signedIn).toBe(false);
    expect((await page.enter(mailed(), { remember: 'yes' })).body).not.toHaveProperty('device');
    expect(db.tables.trusted_devices).toHaveLength(1);
  });
});

describe('staying signed in', () => {
  const stays = () => db.tables.confirmed_sessions.at(-1)?.stays;

  it('is the answer given with the password, and no without one', async () => {
    const browser = new Browser();
    await browser.logIn({ stay: 'yes' });
    expect(browser.options.get('realm_stay')).toMatchObject({ httpOnly: true, secure: true, sameSite: 'lax', maxAge: 30 * 24 * 60 * 60 });
    await browser.enter(mailed());
    expect([browser.signedIn, stays()]).toEqual([true, true]);
    for (const answered of [{}, { stay: '' }, { stay: 'no' }]) {
      await browser.logIn(answered);
      await browser.enter(mailed());
      expect([browser.jar.has('realm_stay'), stays()]).toEqual([false, false]);
    }
  });

  it('spares no code after signing out', async () => {
    const browser = new Browser();
    await browser.logIn({ stay: 'yes' });
    await browser.enter(mailed());
    await browser.post(logOut);
    expect([...browser.jar.keys()]).toEqual(['realm_device']);
    expect((await browser.logIn({ stay: 'yes' })).body.mfaRequired).toBe(true);
    expect(browser.signedIn).toBe(false);
  });

  it('goes on when a signed-in member confirms once more', async () => {
    db.factors = [APP];
    const browser = new Browser();
    await browser.logIn({ stay: 'yes' });
    await browser.enter('123456');
    await refuseWithoutFreshCode(browser.context(), 'app');
    await browser.enter('123456');
    expect(stays()).toBe(true);
  });
});

describe('the code page', () => {
  const look = (browser: Browser, assurance: SessionAssurance | null = null) => codeStep(browser.context({}, assurance ? { user: { id: MIRA.id }, assurance } : {}), '/catalog');
  const unshown: SessionAssurance = { current: 'aal1', next: 'aal1', confirmed: null };

  it('says where the code went, without the whole address', async () => {
    const browser = new Browser();
    await browser.logIn();
    expect(await look(browser)).toEqual({ leave: null, factor: 'mail', email: 'm•••••a@example.test', within: false, problem: null });
    expect(await look(new Browser())).toEqual({ leave: '/login?error=codeExpired&redirect=%2Fcatalog' });
  });

  it('sends one code for a session nobody confirmed, however often it is opened', async () => {
    const browser = new Browser();
    browser.jar.set('session', `a.${Buffer.from(JSON.stringify({ session_id: '0190a000-0000-7000-8000-000000000199' })).toString('base64url')}.c`);
    for (let index = 0; index < 3; index += 1) expect(await look(browser, unshown)).toMatchObject({ leave: null, factor: 'mail', within: false, problem: null });
    expect(db.mails).toHaveLength(1);
    expect((await browser.enter(mailed())).body.success).toBe(true);
    expect(confirmedBy()).toBe('mail');
    expect(await look(browser, { ...unshown, confirmed: 'mail' })).toEqual({ leave: '/catalog' });
  });

  it('asks for the app when the account has one', async () => {
    db.factors = [APP];
    expect(await look(new Browser(), { current: 'aal1', next: 'aal2', confirmed: null })).toMatchObject({ factor: 'app', within: false });
    expect(await look(new Browser(), { current: 'aal1', next: 'aal2', confirmed: 'app-device' })).toMatchObject({ factor: 'app', within: true });
    expect(db.mails).toEqual([]);
  });
});

/** Calls that open a session at the sign-in service, and what becomes of it. The gate stops everything else (mfaGate.test.ts) */
const OPENING: Record<string, 'waits' | 'notes' | 'keeps nothing'> = {
  'pages/api/auth/login.ts': 'waits',
  'pages/api/auth/callback.ts': 'waits',
  'lib/auth/signInAttempt.ts': 'notes',
  'pages/api/auth/mfa/challenge.ts': 'notes',
  'pages/api/auth/confirm.ts': 'notes',
  'pages/api/auth/seed-reset/complete.ts': 'notes',
  // Only the way to the provider; it comes back to callback.ts
  'pages/api/auth/signin-sso.ts': 'keeps nothing',
  // The address is confirmed first
  'pages/api/auth/register.ts': 'keeps nothing',
  // The password alone, on a client without cookies
  'pages/api/user/profile.ts': 'keeps nothing',
  'pages/api/user/password.ts': 'keeps nothing',
  'pages/api/user/closing.ts': 'keeps nothing',
  'pages/api/auth/mfa/unenroll.ts': 'keeps nothing',
};

it('every way to a session goes through the second factor or notes why not', () => {
  const root = new URL('../../../', import.meta.url);
  const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((name) => /\.(ts|astro)$/.test(name) && !name.includes('__tests__'));
  const opens = files.filter((name) => /auth\.(signInWithPassword|setSession|exchangeCodeForSession|verifyOtp|signInWithOAuth|signUp)\(/.test(readFileSync(new URL(name, root), 'utf8')));
  const kinds = (kind: string) => opens.filter((name) => OPENING[name] === kind);
  expect(opens.filter((name) => !(name in OPENING))).toEqual([]);
  for (const name of kinds('waits')) expect(readFileSync(new URL(name, root), 'utf8'), name).toContain('continueSignIn(');
  for (const name of kinds('notes')) expect(readFileSync(new URL(name, root), 'utf8'), name).toMatch(/confirmSession\(|enterSession\(/);
});

it('every change of the account\'s security forgets the remembered devices', () => {
  const routes = ['user/password', 'auth/reset', 'auth/logout', 'auth/confirm', 'auth/mfa/challenge', 'auth/mfa/enroll', 'auth/mfa/unenroll', 'auth/mfa/verify', 'auth/seed-reset/complete', 'admin/users/ban'];
  for (const route of routes) expect(readFileSync(new URL(`../../../pages/api/${route}.ts`, import.meta.url), 'utf8'), route).toContain('await forgetTrust(');
});
