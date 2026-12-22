/**
 * Outdated pages (plan 20261221_plan_next_stage/01_versioning.md, section 6):
 * every request of a page names the version it was built as. The middleware
 * compares it with the server's own version and with the oldest one that may
 * still write; the event stream tells open pages the same two numbers. Pure,
 * shared by the server, the browser and the assistant.
 */
import { objectWith } from '../validate.ts';
import { compareVersions, parseVersion } from './version.ts';

/** Request header with the version of the page */
export const CLIENT_HEADER = 'X-Realm-Version';
/** `code` of the refusal, beside its localized `error` */
export const OUTDATED_CODE = 'client_outdated';
/**
 * Status of the refusal; no route answers it for anything else. Not 409: many
 * callers take a conflict for "someone else saved first", load again and
 * retry, or take the record for stored already.
 */
export const OUTDATED_STATUS = 412;

/** `outdated`: too old to write; `ahead`: newer than the server, which went back to an older release */
export type ClientState = 'ok' | 'outdated' | 'ahead';

/** The two numbers a page is measured against */
export interface ServerVersions {
  /** The version the server runs */
  version: string;
  /** Pages older than this must not write; null while no change ever shut pages out */
  minClient: string | null;
}

/** The version without its build mark (`0.30.1-alpha+dev`) */
const plain = (text: string) => parseVersion(text.split('+', 1)[0]);

/**
 * Compares a page with the server. A missing or unreadable version comes from
 * a page built before the header existed or from someone else's program; it
 * counts as outdated only once a change shut pages out.
 */
export function clientState(client: string | null, { version, minClient }: ServerVersions): ClientState {
  const page = client === null ? null : plain(client);
  const server = plain(version);
  if (page && server && compareVersions(page, server) > 0) return 'ahead';
  const oldest = minClient === null ? null : plain(minClient);
  if (!oldest) return 'ok';
  return page && compareVersions(page, oldest) >= 0 ? 'ok' : 'outdated';
}

const READING = ['GET', 'HEAD', 'OPTIONS'];
/** Signing in and out and reporting a problem stay possible: they store nothing a newer format could break */
const ALWAYS_OPEN = /^\/api\/(?:auth\/|bug-reports$|feedback$)/;

/** Whether the server refuses this request because of the page it comes from */
export const refusesClient = (method: string, pathname: string, client: string | null, server: ServerVersions): boolean =>
  pathname.startsWith('/api/') && !READING.includes(method.toUpperCase()) && !ALWAYS_OPEN.test(pathname) && clientState(client, server) !== 'ok';

/** Strict parser of the `client` event of the SSE relay */
export function parseServerVersions(value: unknown): ServerVersions | null {
  const fields = objectWith(value, ['version', 'minClient']);
  if (!fields || typeof fields.version !== 'string' || !plain(fields.version)) return null;
  if (fields.minClient !== null && (typeof fields.minClient !== 'string' || !parseVersion(fields.minClient))) return null;
  return { version: fields.version, minClient: fields.minClient };
}
