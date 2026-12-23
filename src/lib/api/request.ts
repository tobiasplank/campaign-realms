/**
 * The one way browser code reaches our own API (plan
 * 20261221_plan_next_stage/01_versioning.md, section 6): `fetch` plus the
 * version of the page, so the server can refuse writes of outdated pages, and
 * the bar when it did. A write ends the use of loads that islands share
 * (`shared.ts`). Answers the page's head already asked for are taken from
 * `early.ts`. ESLint refuses a bare `fetch` elsewhere.
 */
import { CLIENT_HEADER, OUTDATED_STATUS } from '../versions/client';
import { ownVersion } from '../versions/current';
import { announceOutdated } from '../versions/outdated';
import { takeEarly } from './early';
import { sharedWritten } from './shared';

const reads = (method = 'GET') => ['GET', 'HEAD'].includes(method.toUpperCase());

export async function apiFetch(url: string, init: RequestInit = {}): Promise<Response> {
  if (reads(init.method) && init.signal?.aborted !== true) {
    const early = await takeEarly(url);
    if (early) return early;
  }
  const headers = new Headers(init.headers);
  headers.set(CLIENT_HEADER, ownVersion());
  let ok = false;
  try {
    // eslint-disable-next-line no-restricted-syntax -- the one place that calls fetch
    const response = await fetch(url, { ...init, headers });
    ok = response.ok;
    if (response.status === OUTDATED_STATUS) announceOutdated();
    return response;
  } finally {
    // Also when the answer never came: the write may have been stored
    if (!reads(init.method)) sharedWritten(url, ok);
  }
}
