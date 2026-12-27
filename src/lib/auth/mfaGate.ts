/**
 * MFA gate (audit fix WP-02, documentation/20261214_audit_fixplan.md, finding
 * F-A3-1). Whether an account has MFA comes from the account
 * the sign-in service returns for the request, never from the profile, user
 * metadata or the stored session: `next === 'aal2'` means the account has a
 * verified factor. Such accounts need an aal2
 * session for every page and API route except the MFA challenge itself. With
 * the platform setting `mfa_enforced_globally`, accounts without a factor are
 * sent to the MFA setup first.
 */
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { errorCode } from '../api/errors';
import type { Database } from '../../types/database.types';

export type AssuranceLevel = 'aal1' | 'aal2';

export interface SessionAssurance {
  current: AssuranceLevel;
  /** aal2 when the account has a verified factor */
  next: AssuranceLevel;
}

export type MfaGateResult = 'pass' | 'challenge' | 'setup';

export const MFA_CHALLENGE_PATH = '/login/mfa';
export const MFA_SETUP_PATH = '/onboarding/mfa';

/** Reachable with an aal1 session although the account has a factor */
const CHALLENGE_PATHS = new Set([
  MFA_CHALLENGE_PATH,
  '/api/auth/mfa/challenge',
  '/api/auth/login',
  '/api/auth/logout',
  '/imprint',
  '/privacy',
  '/maintenance',
]);

/** Reachable without a factor while MFA is enforced platform-wide */
const SETUP_PATHS = new Set([
  ...CHALLENGE_PATHS,
  MFA_SETUP_PATH,
  '/api/auth/mfa/enroll',
  '/api/auth/mfa/verify',
]);

/** Prefixes the vault steps need before the MFA setup (new accounts) */
const SETUP_PREFIXES = ['/onboarding/vault', '/login/unlock', '/api/crypto/', '/api/auth/'];

export function hasMfaFactor(assurance: SessionAssurance): boolean {
  return assurance.next === 'aal2' || assurance.current === 'aal2';
}

/**
 * What the request needs before it may continue. `assurance` is null for
 * requests without a session.
 */
export function mfaGate(pathname: string, assurance: SessionAssurance | null, enforcedGlobally: boolean): MfaGateResult {
  if (!assurance) return 'pass';
  if (hasMfaFactor(assurance)) {
    if (assurance.current === 'aal2' || CHALLENGE_PATHS.has(pathname)) return 'pass';
    return 'challenge';
  }
  if (!enforcedGlobally) return 'pass';
  if (SETUP_PATHS.has(pathname) || SETUP_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return 'pass';
  return 'setup';
}

/**
 * Assurance levels of a session the sign-in service has just confirmed. Both
 * come from its answer: the level from the token it accepted, the factors from
 * the account it returned, never from what the browser keeps beside the token.
 * Null when the level can't be read; the caller then lets nobody through.
 */
export function sessionAssurance(user: Pick<User, 'factors'>, level: unknown): SessionAssurance | null {
  if (level !== 'aal1' && level !== 'aal2') return null;
  return { current: level, next: user.factors?.some((factor) => factor.status === 'verified') ? 'aal2' : level };
}

/** The same for the request's session; `user` is the answer of `getUser()` in this request (no network call) */
export async function readSessionAssurance(supabase: SupabaseClient<Database>, user: Pick<User, 'factors'>): Promise<SessionAssurance | null> {
  try {
    const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    return sessionAssurance(user, data?.currentLevel);
  } catch (err) {
    console.error('[auth] Reading the assurance level failed:', errorCode(err));
    return null;
  }
}
