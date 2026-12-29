/**
 * Browser side of the change signals (phase F3): one EventSource per page
 * and campaign, shared by all islands. Listeners receive parsed signals;
 * after a reconnect they get a `resync` call, because signals sent while the
 * connection was down are lost. The browser reconnects by itself after a
 * broken connection, but gives up for good on an answer that is no stream (a
 * proxy during a deploy, 503): then the page asks again, less and less often,
 * until the answer says that this person may not listen. A page that was left
 * holds no stream (pageCache.ts); back on it, it is a gap like any other. Loads that islands share (api/shared.ts)
 * hear of every signal first.
 */
import { ownBuild, parseBuildSignal, parseChangeSignal, type ChangeSignal, type RealtimeTable } from './signal';
import { clientState, parseServerVersions } from '../versions/client';
import { ownVersion } from '../versions/current';
import { announceOutdated, isPageOutdated } from '../versions/outdated';
import { isPassing, markFresh, markOld, onLoadAgain, retryDelay } from '../api/loadAgain';
import { apiFetch } from '../api/request';
import { NO_MEMBER_HEADER, parseRoleSignal, REVOKED_EVENT, ROLE_EVENT } from './access';
import { onPageKept } from './pageCache';
import { campaignChanged, setCampaignLive, sharedChanged } from '../api/shared';

export interface RealtimeListener {
  tables: readonly RealtimeTable[];
  onChange: (signal: ChangeSignal | null) => void;
  /** The stream is open for the first time, or already was: earlier changes were not heard */
  onOpen?: () => void;
}

interface Connection {
  /** Null while the page is left */
  source: EventSource | null;
  listeners: Set<RealtimeListener>;
  wasOpen: boolean;
  /** The browser gave up on a stream before this one: listeners may have missed signals even if none was ever open */
  gap: boolean;
  /** How often in a row the page had to ask again */
  tries: number;
  /** Just back on the page: a first refusal may be news from while it was left, so it is asked about at once */
  cameBack: boolean;
  retry: number | null;
}

const connections = new Map<string, Connection>();
/** The page was left; the browser may still show it again */
let pageLeft = false;

/** Window event fired once per new server build (S0b); the Toaster offers a reload */
export const NEW_BUILD_EVENT = 'realm:new-build';

/** Server build already announced on this page, so several streams tell it once */
let announcedBuild: string | null = null;

/** Key of the stream that belongs to no campaign */
const USER = 'user';

function urlFor(campaignId: string | null): string {
  return campaignId ? `/api/events?campaign=${encodeURIComponent(campaignId)}` : '/api/events';
}

/** What the server says to a new stream; an EventSource never tells the status */
async function askStream(campaignId: string | null): Promise<'open' | 'refused' | 'no-member' | 'later'> {
  const stop = new AbortController();
  try {
    const { ok, status, headers } = await apiFetch(urlFor(campaignId), { signal: stop.signal, headers: { Accept: 'text/event-stream' }, cache: 'no-store' });
    if (ok) return 'open';
    if (headers.has(NO_MEMBER_HEADER)) return 'no-member';
    return status >= 400 && !isPassing(status) ? 'refused' : 'later';
  } catch {
    return 'later';
  } finally {
    // Only the status counts, the stream itself goes to the EventSource
    stop.abort();
  }
}

/** Asks again after a while; ends when nobody listens any more or the person may not */
function retryLater(key: string, campaignId: string | null, connection: Connection): void {
  const lost = connection.source;
  const delay = connection.cameBack ? 0 : retryDelay(connection.tries++);
  connection.cameBack = false;
  // Left meanwhile, or back already: then the page asks for itself
  const current = () => connections.get(key) === connection && connection.source === lost;
  connection.retry = window.setTimeout(() => {
    connection.retry = null;
    void askStream(campaignId).then((answer) => {
      if (!current()) return;
      if (answer === 'open') listen(key, campaignId, connection);
      else if (answer === 'later') retryLater(key, campaignId, connection);
      // Signed out or no longer a member: the next subscription starts anew
      else {
        connections.delete(key);
        if (answer === 'no-member') window.dispatchEvent(new CustomEvent(REVOKED_EVENT, { detail: { campaign: campaignId } }));
      }
    });
  }, delay);
}

function open(key: string, campaignId: string | null): Connection {
  const connection: Connection = { source: null, listeners: new Set(), wasOpen: false, gap: false, tries: 0, cameBack: false, retry: null };
  connections.set(key, connection);
  if (!pageLeft) listen(key, campaignId, connection);
  return connection;
}

function listen(key: string, campaignId: string | null, connection: Connection): void {
  connection.source = new EventSource(urlFor(campaignId));
  hear(connection.source, key, campaignId, connection);
}

/** Ends the stream of a connection, whoever still listens */
function silence(key: string, campaignId: string | null, connection: Connection): void {
  connection.source?.close();
  connection.source = null;
  if (connection.retry !== null) window.clearTimeout(connection.retry);
  connection.retry = null;
  markFresh(`stream:${key}`);
  if (campaignId) setCampaignLive(campaignId, false);
}

const campaignOf = (key: string): string | null => (key === USER ? null : key);

if (typeof window !== 'undefined') {
  onPageKept({
    away: () => {
      pageLeft = true;
      for (const [key, connection] of connections) {
        silence(key, campaignOf(key), connection);
        // Everyone loads again once the stream is back
        connection.gap = true;
      }
    },
    back: () => {
      pageLeft = false;
      for (const [key, connection] of connections) {
        connection.tries = 0;
        connection.cameBack = true;
        listen(key, campaignOf(key), connection);
      }
    },
  });
}

function hear(source: EventSource, key: string, campaignId: string | null, connection: Connection): void {
  source.addEventListener('open', () => {
    markFresh(`stream:${key}`);
    if (campaignId) setCampaignLive(campaignId, true);
    // A reopened stream may have missed signals: everyone reloads once.
    if (connection.wasOpen || connection.gap) connection.listeners.forEach((listener) => listener.onChange(null));
    else connection.listeners.forEach((listener) => listener.onOpen?.());
    connection.wasOpen = true;
    connection.gap = false;
    connection.tries = 0;
    connection.cameBack = false;
  });
  source.addEventListener('change', (event) => {
    let signal: ChangeSignal | null;
    try {
      signal = parseChangeSignal(JSON.parse((event as MessageEvent<string>).data));
    } catch {
      return;
    }
    if (!signal) return;
    sharedChanged(signal);
    for (const listener of connection.listeners) {
      if (listener.tables.includes(signal.table)) listener.onChange(signal);
    }
  });
  source.addEventListener('client', (event) => {
    try {
      const server = parseServerVersions(JSON.parse((event as MessageEvent<string>).data));
      if (server && clientState(ownVersion(), server) !== 'ok') announceOutdated();
    } catch {
      // Not JSON: the server refuses the page's next write and says so
    }
  });
  source.addEventListener('build', (event) => {
    let served: string | null;
    try {
      served = parseBuildSignal(JSON.parse((event as MessageEvent<string>).data));
    } catch {
      return;
    }
    if (!served || served === ownBuild() || served === announcedBuild) return;
    announcedBuild = served;
    // The bar for outdated pages says it already
    if (isPageOutdated()) return;
    window.dispatchEvent(new CustomEvent(NEW_BUILD_EVENT));
  });
  source.addEventListener('role', (event) => {
    let role: ReturnType<typeof parseRoleSignal>;
    try {
      role = parseRoleSignal(JSON.parse((event as MessageEvent<string>).data));
    } catch {
      return;
    }
    if (role) window.dispatchEvent(new CustomEvent(ROLE_EVENT, { detail: { campaign: campaignId, role } }));
  });
  source.addEventListener('revoked', () => {
    window.dispatchEvent(new CustomEvent(REVOKED_EVENT, { detail: { campaign: campaignId } }));
  });
  source.addEventListener('error', () => {
    if (campaignId) setCampaignLive(campaignId, false);
    markOld(`stream:${key}`);
    // EventSource tries again by itself unless the answer was no stream (401, 403, 502, 503)
    if (source.readyState !== EventSource.CLOSED || connections.get(key) !== connection) return;
    connection.gap = true;
    retryLater(key, campaignId, connection);
  });
}

/** Everything of a campaign loads again, as after a gap in the stream: what the page could not read before opens now */
export function resyncCampaign(campaignId: string): void {
  campaignChanged(campaignId);
  connections.get(campaignId)?.listeners.forEach((listener) => listener.onChange(null));
}

// A read failed while the streams stay open (loadAgain.ts)
onLoadAgain(() => {
  for (const [key, { listeners }] of connections) {
    campaignChanged(key);
    listeners.forEach((listener) => listener.onChange(null));
  }
});

/**
 * Subscribes to signals of the signed-in user and, with `campaignId`, of a
 * campaign. Returns the unsubscribe function.
 */
export function subscribeRealtime(campaignId: string | null, listener: RealtimeListener): () => void {
  if (typeof window === 'undefined' || typeof EventSource === 'undefined') return () => {};
  const key = campaignId ?? USER;
  const connection = connections.get(key) ?? open(key, campaignId);
  connection.listeners.add(listener);
  if (connection.wasOpen) listener.onOpen?.();
  return () => {
    connection.listeners.delete(listener);
    if (connection.listeners.size === 0) {
      silence(key, campaignId, connection);
      if (connections.get(key) === connection) connections.delete(key);
    }
  };
}
