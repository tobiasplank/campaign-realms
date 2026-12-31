/**
 * The one way browser code reaches our own API (plan
 * 20261221_plan_next_stage/01_versioning.md, section 6): `fetch` plus the
 * version of the page, so the server can refuse writes of outdated pages, and
 * the bar when it did. It also names the account the page was opened for, so
 * nothing is done for another one that signed in meanwhile. A write ends the use of loads that islands share
 * (`shared.ts`). Answers the page's head already asked for are taken from
 * `early.ts`. ESLint refuses a bare `fetch` elsewhere.
 */
import { CLIENT_HEADER, OUTDATED_STATUS } from '../versions/client';
import { ownVersion } from '../versions/current';
import { ACCOUNT_CHANGED_HEADER, ACCOUNT_HEADER, ALWAYS_OPEN } from '../auth/accountGuard';
import { SESSION_ENDED_HEADER } from '../auth/sessionEnd';
import { announceAccountChange, hasAccountChanged } from '../crypto/accountChange';
import { cryptoMemoryStore } from '../crypto/memoryStore';
import { announceSessionEnd, announceSignInNeeded, hasSessionEnded, pageAccount } from '../crypto/sessionEnd';
import { announceOutdated } from '../versions/outdated';
import { takeEarly } from './early';
import { serverAnswered } from './loadAgain';
import { sharedWritten } from './shared';

const reads = (method = 'GET') => ['GET', 'HEAD'].includes(method.toUpperCase());

export async function apiFetch(url: string, init: RequestInit = {}): Promise<Response> {
  // The page waits to be loaded again; what it still holds belongs to another account
  if (hasAccountChanged()) return Response.json({ success: false }, { status: 403 });
  // The page is on its way to the login
  if (hasSessionEnded()) return Response.json({ success: false }, { status: 401 });
  if (reads(init.method) && init.signal?.aborted !== true) {
    const early = await takeEarly(url);
    if (early) return early;
  }
  const headers = new Headers(init.headers);
  headers.set(CLIENT_HEADER, ownVersion());
  const account = cryptoMemoryStore.getUserId() ?? pageAccount();
  if (account && !headers.has(ACCOUNT_HEADER)) headers.set(ACCOUNT_HEADER, account);
  let ok = false;
  try {
    // eslint-disable-next-line no-restricted-syntax -- the one place that calls fetch
    const response = await fetch(url, { ...init, headers }).catch((err: unknown) => {
      // Given up by the page itself, it says nothing about the connection
      if (!init.signal?.aborted) serverAnswered(false);
      throw err;
    });
    serverAnswered(true);
    ok = response.ok;
    if (response.status === OUTDATED_STATUS) announceOutdated();
    if (response.headers.has(ACCOUNT_CHANGED_HEADER)) announceAccountChange();
    if (response.headers.has(SESSION_ENDED_HEADER)) announceSessionEnd();
    else if (response.status === 401 && account && !reads(init.method) && !ALWAYS_OPEN.test(url)) announceSignInNeeded();
    return response;
  } finally {
    // Also when the answer never came: the write may have been stored
    if (!reads(init.method)) sharedWritten(url, ok);
  }
}
