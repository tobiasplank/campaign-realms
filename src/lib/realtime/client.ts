/**
 * Browser side of the change signals (phase F3): one EventSource per page
 * and campaign, shared by all islands. Listeners receive parsed signals;
 * after a reconnect they get a `resync` call, because signals sent while the
 * connection was down are lost. The browser reconnects by itself after a
 * broken connection, but gives up for good on an answer that is no stream (a
 * proxy during a deploy, 503): then the page asks again, less and less often,
 * until the answer says that this person is no member. A connection can also
 * die without a word (standby, another network): the server's beats stay out
 * then, and the page opens a new one, at once when it comes back to the front
 * or online. A page the reader left may wait in memory for the way back; it
 * gives its streams up, because without HTTP/2 a browser opens only six
 * connections to us, and gets new ones when it is shown again. Loads that islands share (api/shared.ts)
 * hear of every signal first.
 */
import { ownBuild, parseBuildSignal, parseChangeSignal, type ChangeSignal, type RealtimeTable } from './signal';
import { clientState, parseServerVersions } from '../versions/client';
import { ownVersion } from '../versions/current';
import { announceOutdated, isPageOutdated } from '../versions/outdated';
import { isPassing, loadsAnyway, markFresh, markOld, onLoadAgain, RETRY_MAX_MS, retryDelay, serverAnswered } from '../api/loadAgain';
import { apiFetch } from '../api/request';
import { NO_MEMBER_HEADER, parseRoleSignal, REVOKED_EVENT, ROLE_EVENT } from './access';
import { campaignChanged, setCampaignLive, sharedChanged } from '../api/shared';

export interface RealtimeListener {
  tables: readonly RealtimeTable[];
  onChange: (signal: ChangeSignal | null) => void;
  /** The stream is open for the first time, or already was: earlier changes were not heard */
  onOpen?: () => void;
}

interface Connection {
  source: EventSource;
  listeners: Set<RealtimeListener>;
  wasOpen: boolean;
  /** The browser gave up on a stream before this one: listeners may have missed signals even if none was ever open */
  gap: boolean;
  /** When the stream began or said something last; null while nothing is to be heard: between two tries, and from a server that does not beat */
  heard: number | null;
  /** When the reader left the page, until a stream is open again */
  left?: number;
  /** How often in a row the page had to ask again */
  tries: number;
  retry: number | null;
}

const connections = new Map<string, Connection>();

/** Almost three beats of the server (eventStream.ts) */
const SILENT_MS = 70_000;
const LOOK_MS = 20_000;

/** Window event fired once per new server build (S0b); the Toaster offers a reload */
export const NEW_BUILD_EVENT = 'realm:new-build';

/** Server build already announced on this page, so several streams tell it once */
let announcedBuild: string | null = null;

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

/** Asks again after a while; ends when nobody listens any more or the person is no member */
function retryLater(key: string, campaignId: string | null, connection: Connection, delay = retryDelay(connection.tries++)): void {
  const current = () => connections.get(key) === connection;
  connection.heard = null;
  connection.retry = window.setTimeout(() => {
    connection.retry = null;
    void askStream(campaignId).then((answer) => {
      if (!current() || hidden) return;
      if (answer === 'open') connect(key, connection);
      else if (answer === 'later') retryLater(key, campaignId, connection);
      // Signed out: another tab may sign in again, and whoever listens stays
      else if (answer === 'refused') retryLater(key, campaignId, connection, RETRY_MAX_MS);
      else {
        connections.delete(key);
        window.dispatchEvent(new CustomEvent(REVOKED_EVENT, { detail: { campaign: campaignId } }));
      }
    });
  }, delay);
}

const campaignOf = (key: string): string | null => (key === 'user' ? null : key);

/** Gives the connection a new stream in place of the one it had */
function connect(key: string, connection: Connection): void {
  const campaignId = campaignOf(key);
  connection.source.close();
  if (connection.retry !== null) window.clearTimeout(connection.retry);
  connection.retry = null;
  const since = connection.heard ?? connection.left;
  connection.heard = Date.now();
  connection.gap = true;
  if (campaignId) setCampaignLive(campaignId, false);
  markOld(`stream:${key}`, since);
  connection.source = new EventSource(urlFor(campaignId));
  hear(connection.source, key, campaignId, connection);
}

/** New streams for those that went silent; `wake`: the page is back, so also for those that wait for their next try */
function look(wake = false, all = false): void {
  for (const [key, connection] of connections) {
    const silent = connection.heard !== null && Date.now() - connection.heard > SILENT_MS;
    if (all || silent || (wake && connection.source.readyState !== EventSource.OPEN)) connect(key, connection);
  }
}

const onWake = () => {
  if (!hidden && document.visibilityState === 'visible') look(true);
};
/** Another network, or none: what was open before is dead, whatever it looks like. New streams find out, and the page says so soon */
const onNetwork = () => {
  if (!hidden) look(true, true);
};
/** The reader left the page; the browser may still keep it */
let hidden = false;
const onHide = () => {
  hidden = true;
  for (const [key, connection] of connections) {
    connection.source.close();
    if (connection.retry !== null) window.clearTimeout(connection.retry);
    connection.retry = null;
    connection.heard = null;
    connection.left = Date.now();
    connection.gap = true;
    const campaignId = campaignOf(key);
    // What was loaded before may be old by the time the page is shown again
    if (campaignId) setCampaignLive(campaignId, false);
  }
};
const onShow = () => {
  // The first time it is shown its streams are just being opened
  if (!hidden) return;
  hidden = false;
  onWake();
};
let looking: ReturnType<typeof setInterval> | null = null;

/** Watches the streams as long as there are any */
function watchStreams(): void {
  if (connections.size > 0 === (looking !== null)) return;
  if (looking === null) {
    looking = setInterval(look, LOOK_MS);
    window.addEventListener('online', onNetwork);
    window.addEventListener('offline', onNetwork);
    window.addEventListener('pagehide', onHide);
    window.addEventListener('pageshow', onShow);
    document.addEventListener('visibilitychange', onWake);
  } else {
    clearInterval(looking);
    looking = null;
    window.removeEventListener('online', onNetwork);
    window.removeEventListener('offline', onNetwork);
    window.removeEventListener('pagehide', onHide);
    window.removeEventListener('pageshow', onShow);
    document.removeEventListener('visibilitychange', onWake);
  }
}

function open(key: string, campaignId: string | null): Connection {
  const connection: Connection = { source: new EventSource(urlFor(campaignId)), listeners: new Set(), wasOpen: false, gap: false, heard: Date.now(), tries: 0, retry: null };
  hear(connection.source, key, campaignId, connection);
  connections.set(key, connection);
  watchStreams();
  return connection;
}

function hear(source: EventSource, key: string, campaignId: string | null, connection: Connection): void {
  source.addEventListener('open', () => {
    serverAnswered(true);
    markFresh(`stream:${key}`);
    connection.heard = null;
    connection.left = undefined;
    if (campaignId) setCampaignLive(campaignId, true);
    // A reopened stream may have missed signals: everyone reloads once.
    if (connection.wasOpen || connection.gap) {
      if (campaignId) loadsAnyway();
      connection.listeners.forEach((listener) => listener.onChange(null));
    }
    else connection.listeners.forEach((listener) => listener.onOpen?.());
    connection.wasOpen = true;
    connection.gap = false;
    connection.tries = 0;
  });
  source.addEventListener('beat', () => {
    connection.heard = Date.now();
  });
  // Signals were lost on their way to the server
  source.addEventListener('resync', () => loadAll(key, connection));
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
    markOld(`stream:${key}`, connection.heard ?? undefined);
    // EventSource tries again by itself unless the answer was no stream (401, 403, 502, 503)
    if (source.readyState !== EventSource.CLOSED || connections.get(key) !== connection) return;
    connection.gap = true;
    retryLater(key, campaignId, connection);
  });
}

function loadAll(key: string, { listeners }: Connection): void {
  campaignChanged(key);
  listeners.forEach((listener) => listener.onChange(null));
}

/** Everything of a campaign loads again, as after a gap in the stream: what the page could not read before opens now */
export function resyncCampaign(campaignId: string): void {
  campaignChanged(campaignId);
  connections.get(campaignId)?.listeners.forEach((listener) => listener.onChange(null));
}

// A read failed while the streams stay open (loadAgain.ts)
onLoadAgain(
  (now) => {
    if (now) look(true);
    for (const [key, connection] of connections) loadAll(key, connection);
  },
  () => {
    // After the browser gave up, the page asks anyway
    if (!hidden) for (const [key, { source }] of connections) if (source.readyState === EventSource.CONNECTING) return void askStream(campaignOf(key));
  },
);

/**
 * Subscribes to signals of the signed-in user and, with `campaignId`, of a
 * campaign. Returns the unsubscribe function.
 */
export function subscribeRealtime(campaignId: string | null, listener: RealtimeListener): () => void {
  if (typeof window === 'undefined' || typeof EventSource === 'undefined') return () => {};
  const key = campaignId ?? 'user';
  const connection = connections.get(key) ?? open(key, campaignId);
  connection.listeners.add(listener);
  if (connection.wasOpen) listener.onOpen?.();
  return () => {
    connection.listeners.delete(listener);
    if (connection.listeners.size === 0) {
      connection.source.close();
      markFresh(`stream:${key}`);
      if (connection.retry !== null) window.clearTimeout(connection.retry);
      if (campaignId) setCampaignLive(campaignId, false);
      if (connections.get(key) === connection) connections.delete(key);
      watchStreams();
    }
  };
}
