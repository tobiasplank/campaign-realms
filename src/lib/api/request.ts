/**
 * The one way browser code reaches our own API (plan
 * 20261221_plan_next_stage/01_versioning.md, section 6): `fetch` plus the
 * version of the page, so the server can refuse writes of outdated pages, and
 * the bar when it did. ESLint refuses a bare `fetch` elsewhere.
 */
import { CLIENT_HEADER, OUTDATED_STATUS } from '../versions/client';
import { ownVersion } from '../versions/current';
import { announceOutdated } from '../versions/outdated';

export async function apiFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set(CLIENT_HEADER, ownVersion());
  // eslint-disable-next-line no-restricted-syntax -- the one place that calls fetch
  const response = await fetch(url, { ...init, headers });
  if (response.status === OUTDATED_STATUS) announceOutdated();
  return response;
}
