/**
 * MFA gate (audit fix WP-02, documentation/20261214_audit_fixplan.md, finding
 * F-A3-1). Whether an account has MFA comes from the session's assurance
 * levels, never from the profile or user metadata: `nextLevel === 'aal2'`
 * means the account has a verified factor. Such accounts need an aal2
 * session for every page and API route except the MFA challenge itself. With
 * the platform setting `mfa_enforced_globally`, accounts without a factor are
 * sent to the MFA setup first.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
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

/** Parses the client's answer; anything unexpected counts as aal1 */
export function toSessionAssurance(data: { currentLevel: unknown; nextLevel: unknown } | null | undefined): SessionAssurance {
  const level = (value: unknown): AssuranceLevel => (value === 'aal2' ? 'aal2' : 'aal1');
  return { current: level(data?.currentLevel), next: level(data?.nextLevel) };
}

/** Assurance levels of the request's session (reads the session, no network call) */
export async function readSessionAssurance(supabase: SupabaseClient<Database>): Promise<SessionAssurance> {
  try {
    const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    return toSessionAssurance(data);
  } catch (err) {
    console.error('[auth] Reading the assurance level failed:', err instanceof Error ? err.name : 'unknown');
    return toSessionAssurance(null);
  }
}
