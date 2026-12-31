import { createServerClient } from '@supabase/ssr';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ConfirmedBy } from '../confirmedSessions';
import { hasMfaFactor, mfaGate, readSessionAssurance, sessionAssurance, type SessionAssurance } from '../mfaGate';
import type { Database } from '../../../types/database.types';

const noted = vi.hoisted(() => ({ by: null as ConfirmedBy | null | undefined }));
const USE = vi.hoisted(() => ({ sessionId: 's', stays: true, usedAt: 0 }));
vi.mock('../confirmedSessions', async (original) => ({ ...(await original<typeof import('../confirmedSessions')>()), readConfirmation: async () => noted.by && { method: noted.by, at: 0, use: USE } }));

const unshown: SessionAssurance = { current: 'aal1', next: 'aal1', confirmed: null };
const noFactor: SessionAssurance = { ...unshown, confirmed: 'mail' };
const pending: SessionAssurance = { current: 'aal1', next: 'aal2', confirmed: null };
const confirmed: SessionAssurance = { current: 'aal2', next: 'aal2', confirmed: null };

describe('mfaGate', () => {
  it('lets requests without a session pass', () => {
    expect(mfaGate('/api/campaigns/x/content', null, true)).toBe('pass');
  });

  it('asks accounts with a factor and an aal1 session to confirm, also on the API', () => {
    expect(mfaGate('/dashboard', pending, false)).toBe('challenge');
    expect(mfaGate('/api/crypto/vault', pending, false)).toBe('challenge');
    expect(mfaGate('/api/auth/mfa/unenroll', pending, false)).toBe('challenge');
    expect(mfaGate('/api/auth/mfa/enroll', pending, false)).toBe('challenge');
  });

  it('keeps the challenge, login and logout reachable with an aal1 session', () => {
    for (const path of ['/login/mfa', '/api/auth/mfa/challenge', '/api/auth/login', '/api/auth/logout', '/api/user/language', '/imprint']) {
      expect(mfaGate(path, pending, false)).toBe('pass');
    }
  });

  it('keeps every other way in open that brings its own second factor', () => {
    for (const assurance of [pending, unshown]) {
      for (const path of ['/api/auth/confirm', '/api/auth/callback', '/api/auth/signin-sso', '/login/forgot', '/api/auth/forgot', '/api/auth/seed-reset/challenge', '/api/auth/seed-reset/complete']) expect(mfaGate(path, assurance, false)).toBe('pass');
      for (const path of ['/login/reset', '/api/auth/reset', '/onboarding/vault', '/login/unlock']) expect(mfaGate(path, assurance, false)).toBe('challenge');
    }
  });

  it('lets aal2 sessions pass everywhere', () => {
    expect(mfaGate('/api/admin/users', confirmed, true)).toBe('pass');
  });

  it('asks accounts without an app for a mailed code, whatever the platform wants', () => {
    for (const enforced of [true, false]) {
      expect(mfaGate('/dashboard', unshown, enforced)).toBe('challenge');
      expect(mfaGate('/api/campaigns/x/content', unshown, enforced)).toBe('challenge');
      for (const path of ['/login/mfa', '/api/auth/mfa/challenge', '/api/auth/mfa/send', '/api/auth/logout', '/imprint']) expect(mfaGate(path, unshown, enforced)).toBe('pass');
    }
  });

  it('takes any proof for them', () => {
    for (const by of ['mail', 'app', 'recovery', 'link', 'seed', 'mail-device', 'app-device', 'pause', 'before'] as const) expect(mfaGate('/dashboard', { ...unshown, confirmed: by }, false)).toBe('pass');
  });

  it('takes only the app for accounts with one, or a device that has shown it', () => {
    for (const by of ['mail', 'app', 'recovery', 'link', 'seed', 'mail-device', 'pause', 'before'] as const) expect(mfaGate('/dashboard', { ...pending, confirmed: by }, false)).toBe('challenge');
    expect(mfaGate('/dashboard', { ...pending, confirmed: 'app-device' }, false)).toBe('pass');
  });

  it('lets confirmed accounts without a factor pass while MFA is optional', () => {
    expect(mfaGate('/api/campaigns/x/content', noFactor, false)).toBe('pass');
  });

  it('leaves new accounts at the choice for their codes, but not before the session is confirmed', () => {
    expect(mfaGate('/onboarding/code', noFactor, true)).toBe('pass');
    expect(mfaGate('/onboarding/code', unshown, false)).toBe('challenge');
  });

  it('sends accounts without a factor to the setup while MFA is enforced', () => {
    expect(mfaGate('/dashboard', noFactor, true)).toBe('setup');
    expect(mfaGate('/api/campaigns/x/content', noFactor, true)).toBe('setup');
    for (const path of ['/onboarding/mfa', '/api/auth/mfa/enroll', '/api/auth/mfa/verify', '/onboarding/vault', '/api/crypto/vault', '/login/unlock']) {
      expect(mfaGate(path, noFactor, true)).toBe('pass');
    }
  });
});

type Factors = Parameters<typeof sessionAssurance>[0];
const withFactor = { factors: [{ id: 'app', status: 'verified', factor_type: 'totp' }] } as Factors;

describe('sessionAssurance', () => {
  it('takes the level of the session and the factors of the account', () => {
    expect(sessionAssurance(withFactor, 'aal1')).toEqual(pending);
    expect(sessionAssurance(withFactor, 'aal2')).toEqual(confirmed);
    expect(sessionAssurance({}, 'aal1', 'mail')).toEqual(noFactor);
    expect(sessionAssurance({}, 'aal1')).toEqual(unshown);
    expect(hasMfaFactor(pending)).toBe(true);
    expect(hasMfaFactor(noFactor)).toBe(false);
  });

  it('counts only factors that were set up to the end', () => {
    expect(sessionAssurance({ factors: [{ ...withFactor.factors![0]!, status: 'unverified' }] }, 'aal1')).toEqual(unshown);
  });

  it('knows no level but the two', () => {
    for (const level of ['aal3', null, undefined, 2]) expect(sessionAssurance(withFactor, level)).toBeNull();
  });
});

describe('readSessionAssurance', () => {
  const account = (user: Factors) => ({ id: 'u', ...user });
  afterEach(() => void (noted.by = null));
  const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const expires = Math.floor(Date.now() / 1000) + 3000;
  /** The library itself with a stored session, as the server reads it from the cookies */
  const clientWith = (level: string, storedUser: object) => {
    const token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ aal: level, exp: expires, sub: 'u' })}.${b64('signature')}`;
    const session = { access_token: token, refresh_token: 'r', expires_at: expires, expires_in: 3000, token_type: 'bearer', user: storedUser };
    return createServerClient<Database>('http://127.0.0.1:9', 'key', { cookies: { getAll: () => [{ name: 'sb-127-auth-token', value: `base64-${b64(session)}` }], setAll: () => undefined } });
  };

  it('asks the account, whatever the stored session says', async () => {
    for (const stored of [{ id: 'u' }, { id: 'u', ...withFactor }]) {
      expect(await readSessionAssurance(clientWith('aal1', stored), account(withFactor))).toEqual(pending);
      expect(await readSessionAssurance(clientWith('aal2', stored), account(withFactor))).toEqual(confirmed);
      expect(await readSessionAssurance(clientWith('aal1', stored), account({}))).toEqual(unshown);
    }
  });

  it('asks how a session of the first level was confirmed, and never guesses it', async () => {
    noted.by = 'mail';
    expect(await readSessionAssurance(clientWith('aal1', { id: 'u' }), account({}))).toEqual({ ...noFactor, use: USE });
    // An app's code needs no note to count, only to say when it was used
    expect(await readSessionAssurance(clientWith('aal2', { id: 'u' }), account(withFactor))).toEqual({ ...confirmed, use: USE });
    noted.by = undefined;
    expect(await readSessionAssurance(clientWith('aal1', { id: 'u' }), account({}))).toBeNull();
    expect(await readSessionAssurance(clientWith('aal2', { id: 'u' }), account(withFactor))).toEqual(confirmed);
  });

  it('answers null without a readable session', async () => {
    const empty = createServerClient<Database>('http://127.0.0.1:9', 'key', { cookies: { getAll: () => [], setAll: () => undefined } });
    expect(await readSessionAssurance(empty, account(withFactor))).toBeNull();
  });
});
