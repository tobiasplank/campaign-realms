import { createServerClient } from '@supabase/ssr';
import { describe, expect, it } from 'vitest';
import { hasMfaFactor, mfaGate, readSessionAssurance, sessionAssurance, type SessionAssurance } from '../mfaGate';
import type { Database } from '../../../types/database.types';

const noFactor: SessionAssurance = { current: 'aal1', next: 'aal1' };
const pending: SessionAssurance = { current: 'aal1', next: 'aal2' };
const confirmed: SessionAssurance = { current: 'aal2', next: 'aal2' };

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
    for (const path of ['/login/mfa', '/api/auth/mfa/challenge', '/api/auth/login', '/api/auth/logout', '/imprint']) {
      expect(mfaGate(path, pending, false)).toBe('pass');
    }
  });

  it('lets aal2 sessions pass everywhere', () => {
    expect(mfaGate('/api/admin/users', confirmed, true)).toBe('pass');
  });

  it('lets accounts without a factor pass while MFA is optional', () => {
    expect(mfaGate('/api/campaigns/x/content', noFactor, false)).toBe('pass');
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
    expect(sessionAssurance({}, 'aal1')).toEqual(noFactor);
    expect(hasMfaFactor(pending)).toBe(true);
    expect(hasMfaFactor(noFactor)).toBe(false);
  });

  it('counts only factors that were set up to the end', () => {
    expect(sessionAssurance({ factors: [{ ...withFactor.factors![0]!, status: 'unverified' }] }, 'aal1')).toEqual(noFactor);
  });

  it('knows no level but the two', () => {
    for (const level of ['aal3', null, undefined, 2]) expect(sessionAssurance(withFactor, level)).toBeNull();
  });
});

describe('readSessionAssurance', () => {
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
      expect(await readSessionAssurance(clientWith('aal1', stored), withFactor)).toEqual(pending);
      expect(await readSessionAssurance(clientWith('aal2', stored), withFactor)).toEqual(confirmed);
      expect(await readSessionAssurance(clientWith('aal1', stored), {})).toEqual(noFactor);
    }
  });

  it('answers null without a readable session', async () => {
    const empty = createServerClient<Database>('http://127.0.0.1:9', 'key', { cookies: { getAll: () => [], setAll: () => undefined } });
    expect(await readSessionAssurance(empty, withFactor)).toBeNull();
  });
});
