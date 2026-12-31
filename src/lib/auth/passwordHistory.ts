/**
 * The last five passwords an account signed in with (`used_passwords`,
 * migration 20261230116000_password_history.sql): a new one must not be among
 * them. Only slow, salted digests are kept, the database drops older ones.
 * An account from before the list enters its password the next time it is
 * typed and right. Server only.
 */
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../types/database.types';
import { errorCode } from '../api/errors';

type ServiceClient = SupabaseClient<Database>;

/** 2^15 blocks of 1 KiB each time, about 32 MiB */
const COST = 15;
const DIGEST = /^scrypt:(\d\d):([A-Za-z0-9+/]{22}==):([A-Za-z0-9+/]{43}=)$/;

const derive = (password: string, salt: Buffer, cost: number): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    scrypt(password.normalize('NFC'), salt, 32, { N: 2 ** cost, r: 8, p: 1, maxmem: 2 ** cost * 8 * 128 * 2 }, (err, key) => (err ? reject(err) : resolve(key)));
  });

export async function passwordDigest(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `scrypt:${COST}:${salt.toString('base64')}:${(await derive(password, salt, COST)).toString('base64')}`;
}

export async function matchesDigest(password: string, digest: string): Promise<boolean> {
  const [, cost, salt, key] = DIGEST.exec(digest) ?? [];
  // A cost beyond ours was never written here
  if (!key || Number(cost) > COST) return false;
  return timingSafeEqual(await derive(password, Buffer.from(salt, 'base64'), Number(cost)), Buffer.from(key, 'base64'));
}

/** Whether it is one of the last five; undefined when nobody can say */
export async function wasUsed(service: ServiceClient, userId: string, password: string): Promise<boolean | undefined> {
  const { data, error } = await service.from('used_passwords').select('digest').eq('user_id', userId).order('created_at', { ascending: false }).limit(5);
  if (error) {
    console.error('[auth] Reading the earlier passwords failed:', errorCode(error));
    return undefined;
  }
  // One after the other: each takes its 32 MiB
  for (const { digest } of data) if (await matchesDigest(password, digest)) return true;
  return false;
}

/** Notes a password that is set. When that fails, only this one could be chosen again */
export async function noteUsed(service: ServiceClient, userId: string, password: string, first = false): Promise<void> {
  try {
    const { error } = await service.rpc('note_used_password', { p_user_id: userId, p_digest: await passwordDigest(password), p_first: first });
    if (error) console.error('[auth] Noting the password failed:', errorCode(error));
  } catch (err) {
    console.error('[auth] Noting the password failed:', errorCode(err));
  }
}

/** After a right password: enters it when the account has no list yet. Nobody waits for it */
export async function noteFirst(service: ServiceClient, userId: string, password: string): Promise<void> {
  try {
    const { count, error } = await service.from('used_passwords').select('id', { count: 'exact', head: true }).eq('user_id', userId);
    if (!error && count === 0) await noteUsed(service, userId, password, true);
  } catch (err) {
    console.error('[auth] Looking for earlier passwords failed:', errorCode(err));
  }
}
