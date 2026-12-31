/**
 * "Remember this device for 30 days", which only the assistant offers: it
 * signs in anew at every start, and there the password is then enough. It
 * keeps a random secret in a file; the database keeps its digest, the account
 * and the end (`trusted_devices`). Browsers stay signed in instead
 * (staySignedIn.ts), and the known devices of devices.ts only spare a warning,
 * never a code. Server only.
 */
import { errorCode } from '../api/errors';
import { createSupabaseServiceClient } from '../supabase';
import { isSecret, makeSecret, secretHash } from './signInCode';

const TRUST_MS = 30 * 24 * 60 * 60 * 1000;

export type Factor = 'mail' | 'app';

/** Whether this device has shown this factor of the account in the last 30 days */
export async function isTrusted(userId: string, factor: Factor, secret: string): Promise<boolean> {
  const service = isSecret(secret) ? createSupabaseServiceClient() : null;
  if (!service) return false;
  const { data, error } = await service
    .from('trusted_devices')
    .select('id')
    .eq('user_id', userId)
    .eq('secret_hash', secretHash(secret))
    .eq('kind', 'assistant')
    .eq('factor', factor)
    .gt('expires_at', new Date().toISOString())
    .maybeSingle();
  if (error) console.error('[auth] Looking up the remembered device failed:', errorCode(error));
  return Boolean(data);
}

/** Remembers the device; the secret to keep there, null when it could not. A failure never undoes the sign-in */
export async function trustDevice(userId: string, factor: Factor): Promise<string | null> {
  const service = createSupabaseServiceClient();
  if (!service) return null;
  const secret = makeSecret();
  const now = Date.now();
  const { error } = await service.from('trusted_devices').upsert(
    { user_id: userId, kind: 'assistant', factor, secret_hash: secretHash(secret), created_at: new Date(now).toISOString(), expires_at: new Date(now + TRUST_MS).toISOString() },
    { onConflict: 'user_id,secret_hash' },
  );
  if (error) {
    console.error('[auth] Remembering the device for a while failed:', errorCode(error));
    return null;
  }
  return secret;
}

/**
 * Forgets every remembered device of the account, with the sessions that rest
 * on one, and the codes on their way. Called wherever the account's security
 * changes (`__tests__/secondFactor.test.ts` lists the places); asked twice,
 * because a device that stays remembered is worse than a slow answer.
 */
export async function forgetTrust(userId: string): Promise<boolean> {
  const service = createSupabaseServiceClient();
  if (!service) return false;
  let { error } = await service.rpc('forget_second_factors', { p_user_id: userId });
  if (error) ({ error } = await service.rpc('forget_second_factors', { p_user_id: userId }));
  if (error) console.error('[auth] Forgetting the remembered devices failed:', errorCode(error));
  return !error;
}
