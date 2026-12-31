/**
 * MFA gate (audit fix WP-02, documentation/20261214_audit_fixplan.md, finding
 * F-A3-1). Whether an account has MFA comes from the account
 * the sign-in service returns for the request, never from the profile, user
 * metadata or the stored session: `next === 'aal2'` means the account has a
 * verified factor. Such accounts need an aal2
 * session for every page and API route except the MFA challenge itself, or one
 * from a remembered device that has shown the app before (never enough for the
 * admin page, admin.ts). All other accounts need a session the server noted as
 * confirmed: by a mailed code, a link from a mail or the recovery seed. With
 * the platform setting `mfa_enforced_globally`, accounts without a factor are
 * sent to the MFA setup first.
 */
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { errorCode } from '../api/errors';
import { createSupabaseServiceClient } from '../supabase';
import { PASSWORD_FORGOT_PATH } from './passwordReset';
import { CODE_CHOICE_PATH } from './vaultOnboarding';
import { readConfirmation, type ConfirmedBy } from './confirmedSessions';
import type { SignInUse } from './staySignedIn';
import type { Database } from '../../types/database.types';

export type AssuranceLevel = 'aal1' | 'aal2';

export interface SessionAssurance {
  current: AssuranceLevel;
  /** aal2 when the account has a verified factor */
  next: AssuranceLevel;
  /** How the server saw the second factor of an aal1 session; null when it didn't */
  confirmed: ConfirmedBy | null;
  /** When the session was used last; missing when the server has no note of it */
  use?: SignInUse;
  /** Missing like `use`; false until the list of devices knows what it runs on */
  described?: boolean;
}

export type MfaGateResult = 'pass' | 'challenge' | 'setup';

export const MFA_CHALLENGE_PATH = '/login/mfa';
export const MFA_SETUP_PATH = '/onboarding/mfa';

/** Reachable before the second factor was shown */
const CHALLENGE_PATHS = new Set([
  MFA_CHALLENGE_PATH,
  '/api/auth/mfa/challenge',
  '/api/auth/mfa/send',
  '/api/auth/login',
  '/api/auth/logout',
  // Another way in, which brings its own second factor: a link from a mail, the recovery seed, a provider
  '/api/auth/confirm',
  PASSWORD_FORGOT_PATH,
  '/api/auth/forgot',
  '/api/auth/seed-reset/challenge',
  '/api/auth/seed-reset/complete',
  '/api/auth/signin-sso',
  '/api/auth/callback',
  // Before that it changes only this device, never the account (language.ts)
  '/api/user/language',
  '/imprint',
  '/privacy',
  '/maintenance',
]);

/** Reachable without a factor while MFA is enforced platform-wide */
const SETUP_PATHS = new Set([
  ...CHALLENGE_PATHS,
  MFA_SETUP_PATH,
  // The step of new accounts, which then offers only the app
  CODE_CHOICE_PATH,
  '/api/auth/mfa/enroll',
  '/api/auth/mfa/verify',
]);

/** Prefixes the vault steps need before the MFA setup (new accounts) */
const SETUP_PREFIXES = ['/onboarding/vault', '/login/unlock', '/api/crypto/', '/api/auth/'];

export function hasMfaFactor(assurance: SessionAssurance): boolean {
  return assurance.next === 'aal2' || assurance.current === 'aal2';
}

/** Whether the session has shown the factor its account has now; one from before the app was set up hasn't */
export function isConfirmed({ current, next, confirmed }: SessionAssurance): boolean {
  if (current === 'aal2') return true;
  return next === 'aal2' ? confirmed === 'app-device' : confirmed !== null;
}

/**
 * What the request needs before it may continue. `assurance` is null for
 * requests without a session.
 */
export function mfaGate(pathname: string, assurance: SessionAssurance | null, enforcedGlobally: boolean): MfaGateResult {
  if (!assurance) return 'pass';
  if (!isConfirmed(assurance)) return CHALLENGE_PATHS.has(pathname) ? 'pass' : 'challenge';
  if (hasMfaFactor(assurance)) return 'pass';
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
export function sessionAssurance(user: Pick<User, 'factors'>, level: unknown, confirmed: ConfirmedBy | null = null): SessionAssurance | null {
  if (level !== 'aal1' && level !== 'aal2') return null;
  return { current: level, next: user.factors?.some((factor) => factor.status === 'verified') ? 'aal2' : level, confirmed };
}

/** The same for the request's session; `user` is the answer of `getUser()` in this request. An aal2 session needs no note to count, one that can't be read keeps nobody out */
export async function readSessionAssurance(supabase: SupabaseClient<Database>, user: Pick<User, 'id' | 'factors'>): Promise<SessionAssurance | null> {
  try {
    const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    const { data: stored } = await supabase.auth.getSession();
    const note = await readConfirmation(createSupabaseServiceClient(), user.id, stored.session?.access_token);
    if (note === undefined && data?.currentLevel === 'aal1') return null;
    const assurance = sessionAssurance(user, data?.currentLevel, data?.currentLevel === 'aal1' ? note?.method : null);
    return assurance && note ? { ...assurance, use: note.use, described: note.described } : assurance;
  } catch (err) {
    console.error('[auth] Reading the assurance level failed:', errorCode(err));
    return null;
  }
}
