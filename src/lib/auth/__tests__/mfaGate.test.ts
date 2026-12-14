import { describe, expect, it } from 'vitest';
import { hasMfaFactor, mfaGate, toSessionAssurance, type SessionAssurance } from '../mfaGate';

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

describe('toSessionAssurance', () => {
  it('reads both levels', () => {
    expect(toSessionAssurance({ currentLevel: 'aal1', nextLevel: 'aal2' })).toEqual(pending);
    expect(hasMfaFactor(pending)).toBe(true);
  });

  it('treats unknown values and missing data as aal1', () => {
    expect(toSessionAssurance({ currentLevel: 'aal3', nextLevel: null })).toEqual(noFactor);
    expect(toSessionAssurance(null)).toEqual(noFactor);
    expect(hasMfaFactor(noFactor)).toBe(false);
  });
});
