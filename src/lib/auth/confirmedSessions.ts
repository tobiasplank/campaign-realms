/**
 * Which sessions have shown their second factor (`confirmed_sessions`,
 * migration 20261229150000_second_factor.sql). An app's code raises the
 * session itself (aal2); everything else is noted here by the server, and
 * mfaGate.ts lets no other session through. Server only.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../types/database.types';
import { errorCode } from '../api/errors';
import { isObject, isUuid } from '../validate';

type ServiceClient = SupabaseClient<Database>;

const METHODS = ['mail', 'app', 'recovery', 'link', 'seed', 'mail-device', 'app-device', 'pause', 'before'] as const;
export type ConfirmedBy = (typeof METHODS)[number];

/** What counts as a code for a new password or another app, by the factor the account has; a remembered device, a pause or a session from before never does */
const SHOWN: Record<'mail' | 'app', ReadonlySet<ConfirmedBy | null>> = { mail: new Set<ConfirmedBy>(['mail', 'app', 'recovery', 'link', 'seed']), app: new Set<ConfirmedBy>(['app']) };
/** And for how long, no matter when the sign-in began */
const FRESH_MS = 10 * 60 * 1000;

/** The session a token belongs to. Only for tokens the sign-in service just gave or checked */
export function sessionIdOf(accessToken: string | undefined): string | null {
  try {
    const claims: unknown = JSON.parse(Buffer.from(accessToken?.split('.')[1] ?? '', 'base64url').toString());
    return isObject(claims) && isUuid(claims.session_id) ? claims.session_id : null;
  } catch {
    return null;
  }
}

/** Notes that the session has shown its second factor; false when that could not be stored */
export async function confirmSession(service: ServiceClient | null, userId: string, accessToken: string | undefined, method: ConfirmedBy): Promise<boolean> {
  const sessionId = sessionIdOf(accessToken);
  if (!service || !sessionId) return false;
  const { error } = await service.from('confirmed_sessions').upsert({ session_id: sessionId, user_id: userId, method, confirmed_at: new Date().toISOString() });
  if (error) console.error('[auth] Noting the second factor failed:', errorCode(error));
  return !error;
}

async function readNote(service: ServiceClient | null, userId: string, accessToken: string | undefined): Promise<{ method: ConfirmedBy; at: number } | null | undefined> {
  const sessionId = sessionIdOf(accessToken);
  if (!service || !sessionId) return undefined;
  const { data, error } = await service.from('confirmed_sessions').select('method, confirmed_at').eq('session_id', sessionId).eq('user_id', userId).maybeSingle();
  if (error) {
    console.error('[auth] Reading the second factor failed:', errorCode(error));
    return undefined;
  }
  const method = METHODS.find((known) => known === data?.method);
  return data && method ? { method, at: Date.parse(data.confirmed_at) } : null;
}

/** How the session was confirmed, null when it wasn't; undefined when nobody can say */
export async function readConfirmation(...asked: Parameters<typeof readNote>): Promise<ConfirmedBy | null | undefined> {
  const note = await readNote(...asked);
  return note ? note.method : note;
}

/** Whether the session has shown a code of the account's factor in the last ten minutes; undefined when nobody can say */
export async function hasFreshCode(service: ServiceClient | null, userId: string, accessToken: string | undefined, factor: 'mail' | 'app', now = Date.now()): Promise<boolean | undefined> {
  const note = await readNote(service, userId, accessToken);
  return note === undefined ? undefined : note !== null && SHOWN[factor].has(note.method) && note.at > now - FRESH_MS;
}
