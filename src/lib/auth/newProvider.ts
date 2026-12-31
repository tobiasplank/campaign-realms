/**
 * Whether a sign-in just connected its provider to an account that was there
 * before: the sign-in service does so by itself when the provider knows the
 * account's address. An identity is used for the first time when it is made.
 */
import type { User } from '@supabase/supabase-js';

/** One database step apart, not two sign-ins */
const AT_ONCE_MS = 2_000;
/** From the provider's answer to our page */
const JUST_NOW_MS = 10 * 60 * 1000;

export function connectedProvider({ created_at, identities }: Pick<User, 'created_at' | 'identities'>, now: number): boolean {
  return (identities ?? []).some(({ provider, created_at: made, last_sign_in_at: used }) => {
    if (provider === 'email' || !made || !used) return false;
    const at = Date.parse(made);
    return now - at < JUST_NOW_MS && Date.parse(used) - at < AT_ONCE_MS && at - Date.parse(created_at) > AT_ONCE_MS;
  });
}
