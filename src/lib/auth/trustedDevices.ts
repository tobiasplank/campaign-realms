/**
 * "Remember this device for 30 days": there the password is enough. The device
 * keeps a random secret, a browser in an httpOnly cookie and the assistant in
 * a file; the database keeps its digest, the account and the end
 * (`trusted_devices`). Apart from the known devices of devices.ts, which only
 * spare a warning and never a code. Server only.
 */
import type { APIContext } from 'astro';
import { errorCode } from '../api/errors';
import { createSupabaseServiceClient } from '../supabase';
import { isSecret, makeSecret, secretHash } from './signInCode';

export const TRUST_COOKIE = 'realm_trusted';
const TRUST_SECONDS = 30 * 24 * 60 * 60;

export type Factor = 'mail' | 'app';
/** Who holds the secret: one kind never counts for the other */
export type DeviceKind = 'browser' | 'assistant';

/** Whether this device has shown this factor of the account in the last 30 days */
export async function isTrusted(userId: string, factor: Factor, kind: DeviceKind, secret: string | undefined): Promise<boolean> {
  const service = isSecret(secret) ? createSupabaseServiceClient() : null;
  if (!service || !isSecret(secret)) return false;
  const { data, error } = await service
    .from('trusted_devices')
    .select('id')
    .eq('user_id', userId)
    .eq('secret_hash', secretHash(secret))
    .eq('kind', kind)
    .eq('factor', factor)
    .gt('expires_at', new Date().toISOString())
    .maybeSingle();
  if (error) console.error('[auth] Looking up the remembered device failed:', errorCode(error));
  return Boolean(data);
}

/** Remembers the device; the secret for the assistant to keep, null when it could not. A failure never undoes the sign-in */
export async function trustDevice(context: Pick<APIContext, 'cookies' | 'url'>, userId: string, factor: Factor, kind: DeviceKind): Promise<string | null> {
  const service = createSupabaseServiceClient();
  if (!service) return null;
  // Accounts that share a browser share its cookie; each has an entry of its own
  const stored = kind === 'browser' ? context.cookies.get(TRUST_COOKIE)?.value : undefined;
  const secret = isSecret(stored) ? stored : makeSecret();
  const now = Date.now();
  const { error } = await service.from('trusted_devices').upsert(
    { user_id: userId, kind, factor, secret_hash: secretHash(secret), created_at: new Date(now).toISOString(), expires_at: new Date(now + TRUST_SECONDS * 1000).toISOString() },
    { onConflict: 'user_id,secret_hash' },
  );
  if (error) {
    console.error('[auth] Remembering the device for a while failed:', errorCode(error));
    return null;
  }
  if (kind === 'browser') context.cookies.set(TRUST_COOKIE, secret, { path: '/', maxAge: TRUST_SECONDS, httpOnly: true, sameSite: 'lax', secure: context.url.protocol === 'https:' });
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
