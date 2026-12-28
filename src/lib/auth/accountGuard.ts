/**
 * Whose page asks (key copies, 2026-12-25). All tabs of a browser share one
 * sign-in, but every page keeps the keys of the account it was opened for.
 * When another account signs in, an old page would go on working with the
 * rights of the one and the keys of the other. So requests of a page with
 * unlocked keys name their account, and the middleware refuses those that
 * don't fit the sign-in. Pure, shared by the server and the browser.
 */

/** Request header with the account whose keys the page holds */
export const ACCOUNT_HEADER = 'X-Realm-Account';
/** Set on the refusal, whose status (403) other refusals share */
export const ACCOUNT_CHANGED_HEADER = 'X-Realm-Account-Changed';
export const ACCOUNT_CHANGED_CODE = 'account_changed';

/** Signing in and out stays possible, as do reports, which belong to nobody */
export const ALWAYS_OPEN = /^\/api\/(?:auth\/|bug-reports$|feedback$)/;

/** Whether the request comes from a page of another account than the one signed in */
export const refusesAccount = (pathname: string, named: string | null, signedIn: string | null): boolean =>
  named !== null && signedIn !== null && named !== signedIn && pathname.startsWith('/api/') && !ALWAYS_OPEN.test(pathname);
