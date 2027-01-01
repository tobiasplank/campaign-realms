/**
 * Which sessions have shown their second factor (`confirmed_sessions`,
 * migration 20261230110000_second_factor.sql). An app's code raises the
 * session itself (aal2); everything else is noted here by the server, and
 * mfaGate.ts lets no other session through. Server only.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../types/database.types';
import { errorCode } from '../api/errors';
import { createSupabaseServiceClient } from '../supabase';
import { isObject, isUuid } from '../validate';
import { deviceNames } from './devices';
import type { SignInUse } from './staySignedIn';

type ServiceClient = SupabaseClient<Database>;

const METHODS = ['mail', 'app', 'recovery', 'link', 'seed', 'mail-device', 'app-device', 'pause', 'before'] as const;
export type ConfirmedBy = (typeof METHODS)[number];

/** What counts as a code for a new password or another app, by the factor the account has; a remembered device, a pause or a session from before never does */
const SHOWN = { mail: new Set<ConfirmedBy>(['mail', 'app', 'recovery', 'link', 'seed']), app: new Set<ConfirmedBy>(['app']), appOrRecovery: new Set<ConfirmedBy>(['app', 'recovery']) } as const satisfies Record<string, ReadonlySet<ConfirmedBy>>;
/** And for how long, no matter when the sign-in began */
const FRESH_MS = 10 * 60 * 1000;
/** In place of a time that is forgotten; no code counts as fresh with it */
const NEVER = new Date(0).toISOString();

/** The session a token belongs to. What it says counts only for tokens the sign-in service just gave or checked */
export function sessionIdOf(accessToken: string | undefined): string | null {
  try {
    const claims: unknown = JSON.parse(Buffer.from(accessToken?.split('.')[1] ?? '', 'base64url').toString());
    return isObject(claims) && isUuid(claims.session_id) ? claims.session_id : null;
  } catch {
    return null;
  }
}

/** Notes that the session has shown its second factor, and whether it stays (staySignedIn.ts); false when that could not be stored */
export async function confirmSession(service: ServiceClient | null, userId: string, accessToken: string | undefined, method: ConfirmedBy, stays: boolean): Promise<boolean> {
  const sessionId = sessionIdOf(accessToken);
  if (!service || !sessionId) return false;
  const now = new Date().toISOString();
  const { error } = await service.from('confirmed_sessions').upsert({ session_id: sessionId, user_id: userId, method, confirmed_at: now, stays, used_at: now });
  if (error) console.error('[auth] Noting the second factor failed:', errorCode(error));
  return !error;
}

export interface Confirmation {
  method: ConfirmedBy;
  at: number;
  use: SignInUse;
  /** Whether the list of devices knows what it runs on */
  described: boolean;
}

/** The server's note on a session, null when there is none; undefined when nobody can say */
export async function readConfirmation(service: ServiceClient | null, userId: string, accessToken: string | undefined): Promise<Confirmation | null | undefined> {
  const sessionId = sessionIdOf(accessToken);
  if (!service || !sessionId) return undefined;
  const { data, error } = await service.from('confirmed_sessions').select('method, confirmed_at, stays, used_at, described').eq('session_id', sessionId).eq('user_id', userId).maybeSingle();
  if (error) {
    console.error('[auth] Reading the second factor failed:', errorCode(error));
    return undefined;
  }
  const method = METHODS.find((known) => known === data?.method);
  return data && method ? { method, at: Date.parse(data.confirmed_at), use: { sessionId, stays: data.stays, usedAt: data.used_at ? Date.parse(data.used_at) : 0 }, described: data.described } : null;
}

/** Notes for the account's list of devices where the session is used from, once and without anybody waiting for it */
export async function describeSession(sessionId: string, headers: Pick<Headers, 'get'>): Promise<void> {
  try {
    const answer = await createSupabaseServiceClient()?.from('confirmed_sessions').update({ ...deviceNames(headers), described: true }).eq('session_id', sessionId).eq('described', false).is('ran_out_at', null);
    if (answer?.error) console.error('[auth] Describing a sign-in failed:', errorCode(answer.error));
  } catch (err) {
    console.error('[auth] Describing a sign-in failed:', errorCode(err));
  }
}

/** Notes that the session ended only because it went unused, and nothing else any more: where and when it was used goes with it. When that fails, open pages leave as with any other end */
export async function noteRanOut(service: ServiceClient | null, sessionId: string): Promise<void> {
  const answer = await service?.from('confirmed_sessions').update({ ran_out_at: new Date().toISOString(), used_at: null, browser: null, system: null, country: null, confirmed_at: NEVER, stays: false }).eq('session_id', sessionId).is('ran_out_at', null);
  if (answer?.error) console.error('[auth] Noting an unused sign-in failed:', errorCode(answer.error));
}

/** Whether a session the sign-in service no longer knows ended only because it went unused. The token is not checked, so this decides nothing but what the page does */
export async function hasRunOut(service: ServiceClient | null, accessToken: string | undefined): Promise<boolean> {
  const sessionId = sessionIdOf(accessToken);
  if (!service || !sessionId) return false;
  const { data, error } = await service.from('confirmed_sessions').select('ran_out_at').eq('session_id', sessionId).maybeSingle();
  if (error) console.error('[auth] Reading an ended sign-in failed:', errorCode(error));
  return Boolean(data?.ran_out_at);
}

/** Whether the session has shown a code of the account's factor in the last ten minutes, or in `within`; undefined when nobody can say */
export async function hasFreshCode(service: ServiceClient | null, userId: string, accessToken: string | undefined, factor: keyof typeof SHOWN, now = Date.now(), within = FRESH_MS): Promise<boolean | undefined> {
  const note = await readConfirmation(service, userId, accessToken);
  return note === undefined ? undefined : note !== null && SHOWN[factor].has(note.method) && note.at > now - within;
}
