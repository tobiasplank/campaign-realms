/**
 * Where an account is signed in, for its member only: one entry per sign-in
 * that counts, with browser, system and country (`list_account_sessions`,
 * migration 20261230130000_devices_and_history.sql). It goes with the sign-in,
 * so at the latest 30 days after its last use. Server only.
 */
import { errorCode } from '../api/errors';
import { createSupabaseServiceClient } from '../supabase';
import type { DeviceNames } from './devices';

export interface AccountDevice extends DeviceNames {
  /** The sign-in; it opens nothing, and only its own account can end it */
  id: string;
  /** The one that asks */
  current: boolean;
  signedInAt: string;
  /** Noted about once a day */
  usedAt: string;
}

/** This device first, then the last used; null when they can't be read */
export async function readDevices(userId: string, ownSession: string | null): Promise<AccountDevice[] | null> {
  const { data, error } = (await createSupabaseServiceClient()?.rpc('list_account_sessions', { p_user_id: userId })) ?? { data: null, error: null };
  if (error) console.error('[auth] Listing the devices failed:', errorCode(error));
  if (!data) return null;
  return data
    .map(({ session_id: id, browser, system, country, signed_in_at: signedInAt, used_at: usedAt }) => ({ id, current: id === ownSession, browser, system, country, signedInAt, usedAt }))
    .sort((a, b) => Number(b.current) - Number(a.current));
}

/** Signs out one device; false when there is no such sign-in, null when nobody can say */
export async function endDevice(userId: string, sessionId: string): Promise<boolean | null> {
  const { data, error } = (await createSupabaseServiceClient()?.rpc('end_account_session', { p_user_id: userId, p_session_id: sessionId })) ?? { data: null, error: null };
  if (error) console.error('[auth] Signing out a device failed:', errorCode(error));
  return typeof data === 'boolean' ? data : null;
}
