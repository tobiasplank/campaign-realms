/**
 * Login password reset by email. The link in the recovery email signs the
 * user in through a one-time email token (GoTrue records `otp` for token
 * hashes, `recovery` for the older link flow). Both prove control of the
 * mailbox, which is what a reset needs; only such a fresh session may set a
 * new password without the current one. The reset never
 * touches the vault: its password and recovery seed stay as they are.
 */
import { isObject } from '../validate';
import { checkPassword, loadCommonWords, type AboutMember } from './passwordRules';

export const PASSWORD_RESET_PATH = '/login/reset';
export const PASSWORD_FORGOT_PATH = '/login/forgot';
/** Shown after the first of the two links that change an address */
export const ADDRESS_CHANGED_PATH = '/login/address-changed';
/** How long after opening the email link the new password may be set */
export const PASSWORD_RESET_WINDOW_MS = 30 * 60 * 1000;

const EMAIL_PROOF_METHODS = new Set(['otp', 'recovery']);

/** True when the session was opened through an email link within the window */
export function hasRecentRecovery(amr: unknown, now = Date.now()): boolean {
  if (!Array.isArray(amr)) return false;
  return amr.some((entry: unknown) => {
    if (!isObject(entry) || typeof entry.method !== 'string' || !EMAIL_PROOF_METHODS.has(entry.method)) return false;
    if (typeof entry.timestamp !== 'number') return false;
    const age = now - entry.timestamp * 1000;
    return age >= -60_000 && age <= PASSWORD_RESET_WINDOW_MS;
  });
}

export type PasswordResetError = 'missingFields' | 'passwordRules' | 'passwordMismatchError';

/** The rules for a new password of the account, asked again on the server */
export async function newPasswordError(password: unknown, confirm: unknown, about: AboutMember): Promise<PasswordResetError | null> {
  if (typeof password !== 'string' || typeof confirm !== 'string' || !password) return 'missingFields';
  if (password !== confirm) return 'passwordMismatchError';
  return checkPassword(password, 'account', await loadCommonWords(), about).ok ? null : 'passwordRules';
}

/** What the rules may not find in the password of this account */
export function aboutUser(user: { email?: string; user_metadata?: Record<string, unknown> } | null | undefined): AboutMember {
  const username = user?.user_metadata?.username;
  return { email: user?.email, username: typeof username === 'string' ? username : null };
}
