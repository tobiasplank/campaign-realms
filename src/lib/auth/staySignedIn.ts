/**
 * "Keep me signed in", ticked where the password is typed: the sign-in then
 * lasts until this device has not been used for 30 days. Without it the
 * browser forgets it when it closes; some browsers bring such cookies back, so
 * the page asks whether it was closed (closedBrowser.ts), and the server ends it
 * after 24 hours without use as well. Every use starts the
 * time anew (`confirmed_sessions`, migration 20261230115000_stay_signed_in.sql).
 *
 * The cookie only says what this browser asked for: before a sign-in the wish,
 * afterwards how long to keep its cookies. The database decides when it ends.
 * Server only.
 */
import { createHash } from 'node:crypto';
import type { APIContext } from 'astro';
import { errorCode } from '../api/errors';
import { createSupabaseServiceClient } from '../supabase';
import { STAY_COOKIE, STAY_SECONDS } from './stayCookie';

const STAY_MS = STAY_SECONDS * 1000;
const LEAVE_MS = 24 * 60 * 60 * 1000;
/** How often a use is noted: rarely, and often enough for the end it moves */
const NOTE_STAY_MS = 24 * 60 * 60 * 1000;
const NOTE_LEAVE_MS = 15 * 60 * 1000;

export interface SignInUse {
  sessionId: string;
  stays: boolean;
  /** When it was used last, as far as noted */
  usedAt: number;
}

type Cookies = Pick<APIContext, 'cookies' | 'url'>;

/** Keeps the member's answer for the sign-in that follows; anything but a yes is a no */
export function wishToStay({ cookies, url }: Cookies, answer: string | null | undefined): void {
  if (answer === 'yes') cookies.set(STAY_COOKIE, '1', { path: '/', maxAge: STAY_SECONDS, httpOnly: true, sameSite: 'lax', secure: url.protocol === 'https:' });
  else forgetStay({ cookies });
}

export const forgetStay = ({ cookies }: Pick<APIContext, 'cookies'>): void => cookies.delete(STAY_COOKIE, { path: '/' });

/** Whether this browser stays signed in */
export const wantsToStay = ({ cookies }: Pick<APIContext, 'cookies'>): boolean => cookies.has(STAY_COOKIE);

/** Names a sign-in for the pages of this browser without giving its id away (closedBrowser.ts); none for one that outlasts the browser */
export const endsWithBrowser = (use: SignInUse | undefined): string | undefined => (use && !use.stays ? createHash('sha256').update(use.sessionId).digest('hex').slice(0, 16) : undefined);

/** Whether the sign-in has gone unused for too long */
export const isUnused = ({ stays, usedAt }: SignInUse, now = Date.now()): boolean => !(now - usedAt < (stays ? STAY_MS : LEAVE_MS));

/** Whether this use should be noted */
export const isNoteDue = ({ stays, usedAt }: SignInUse, now = Date.now()): boolean => now - usedAt > (stays ? NOTE_STAY_MS : NOTE_LEAVE_MS);

/** Notes the use of the sign-in and of the known device. Nobody waits for it; when it fails, the next request tries again */
export async function noteUse(userId: string, { sessionId }: SignInUse, deviceHash: string | null): Promise<void> {
  try {
    const answer = await createSupabaseServiceClient()?.rpc('note_sign_in_use', { p_user_id: userId, p_session_id: sessionId, ...(deviceHash ? { p_device_hash: deviceHash } : {}) });
    if (answer?.error) console.error('[auth] Noting the use of a sign-in failed:', errorCode(answer.error));
  } catch (err) {
    console.error('[auth] Noting the use of a sign-in failed:', errorCode(err));
  }
}
