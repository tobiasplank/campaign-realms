/**
 * When a sign-in was ended on purpose (plan 20261221_plan_next_stage/07,
 * sign-out): the service answers that it no longer knows it, or that the
 * account is gone or suspended. A page then drops its keys and goes to the
 * login (crypto/sessionEnd.ts). A sign-in that only ran out leaves the page
 * as it is, so typed text can still be copied; a connection that broke, a
 * server that restarts or too many requests say nothing about it at all.
 * Pure, shared by the server and the browser.
 */
import { isObject } from '../validate';
import { ALWAYS_OPEN } from './accountGuard';

/** Set on the refusal, whose status (401) other refusals share */
export const SESSION_ENDED_HEADER = 'X-Realm-Session-Ended';
export const SESSION_ENDED_CODE = 'session_ended';

const ENDED_CODES: readonly unknown[] = ['session_not_found', 'refresh_token_not_found', 'user_not_found', 'user_banned'];

/**
 * Whether this error of `getUser` says that the sign-in of the cookies was
 * ended. The library reports a session the service doesn't know like missing
 * or broken cookies, which alone say nothing, so only an error counts for
 * which the service was asked and refused (`refusedByService`, supabase.ts).
 */
export const isEndedSession = (error: unknown, refused: boolean): boolean => refused && isObject(error) && (error.name === 'AuthSessionMissingError' || ENDED_CODES.includes(error.code));

/**
 * What a page rendered for an ended sign-in asks before it removes anything
 * (/api/auth/session): somebody may have signed in again meanwhile, in another
 * tab or before this page came back from the browser's history.
 */
export type SessionState = 'signedIn' | 'none' | 'unknown';

export const sessionStateOf = (signedIn: boolean, ended: boolean, hasCookies: boolean): SessionState => (signedIn ? 'signedIn' : ended || !hasCookies ? 'none' : 'unknown');

/** Whether the service could not answer: it restarts, is busy (409: another request renews the same sign-in) or out of reach */
export const isUnclear = (error: unknown): boolean => isObject(error) && (typeof error.status !== 'number' || error.status === 0 || error.status === 409 || error.status === 429 || error.status >= 500);

/** Whether the request comes from a page that still holds the keys of an account whose sign-in has ended */
export const refusesEnded = (pathname: string, named: string | null, ended: boolean): boolean => ended && named !== null && pathname.startsWith('/api/') && !ALWAYS_OPEN.test(pathname);
