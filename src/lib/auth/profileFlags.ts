/**
 * Privilege flags of a profile (admin, banned, MFA) and the other platform
 * columns are readable and writable only with the service role (audit fix
 * WP-01, documentation/20261214_audit_fixplan.md; migration
 * 20261214150000_protect_profile_columns.sql). Server code reads and writes
 * them only through these helpers, so the flags always come from a source the
 * user cannot write.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../types/database.types';

type ServiceClient = SupabaseClient<Database>;

export interface ProfileFlags {
  isAdmin: boolean;
  isBanned: boolean;
  mfaEnabled: boolean;
  /** The deletion was asked for and hasn't begun, or the person wasn't told yet that the account stays (src/lib/closing/kept.ts) */
  mayBeKept: boolean;
}

/** Columns only the server may change */
export interface ProfileServerUpdate {
  mfa_enabled?: boolean;
  last_password_change?: string;
  public_key_x25519?: string;
  public_key_mlkem?: string | null;
  public_key_ed25519?: string;
  public_key_mldsa?: string;
  key_version?: number;
}

/**
 * Flags of one user, or null when there is no service client, no profile or
 * the read failed. Callers treat null as "no privileges".
 */
export async function readProfileFlags(service: ServiceClient | null, userId: string): Promise<ProfileFlags | null> {
  if (!service) return null;
  const { data, error } = await service
    .from('profiles')
    .select('is_admin, is_banned, mfa_enabled, closing_since, closing_begun_at, closing_kept_told')
    .eq('id', userId)
    .maybeSingle();
  if (error) {
    console.error('[auth] Reading profile flags failed:', error.code);
    return null;
  }
  if (!data) return null;
  return {
    isAdmin: data.is_admin === true,
    isBanned: data.is_banned === true,
    mfaEnabled: data.mfa_enabled === true,
    mayBeKept: (data.closing_since !== null && data.closing_begun_at === null) || data.closing_kept_told === false,
  };
}

/** Writes server-only columns of the user's profile; false when it could not */
export async function updateProfileAsServer(
  service: ServiceClient | null,
  userId: string,
  update: ProfileServerUpdate,
): Promise<boolean> {
  if (!service) {
    console.error('[auth] Profile update needs the service client');
    return false;
  }
  const { error } = await service
    .from('profiles')
    .update({ ...update, updated_at: new Date().toISOString() })
    .eq('id', userId);
  if (error) {
    console.error('[auth] Profile update failed:', error.code);
    return false;
  }
  return true;
}
