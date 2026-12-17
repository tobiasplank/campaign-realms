/**
 * Browser side of the change signals (phase F3): one EventSource per page
 * and campaign, shared by all islands. Listeners receive parsed signals;
 * after a reconnect they get a `resync` call, because signals sent while the
 * connection was down are lost.
 */
import { ownBuild, parseBuildSignal, parseChangeSignal, type ChangeSignal, type RealtimeTable } from './signal';

export interface RealtimeListener {
  tables: readonly RealtimeTable[];
  onChange: (signal: ChangeSignal | null) => void;
}

interface Connection {
  source: EventSource;
  listeners: Set<RealtimeListener>;
  wasOpen: boolean;
}

const connections = new Map<string, Connection>();

/** Window event fired when the membership of a watched campaign ended. */
export const REVOKED_EVENT = 'realm:campaign-revoked';

/** Window event fired once per new server build (S0b); the Toaster offers a reload */
export const NEW_BUILD_EVENT = 'realm:new-build';

/** Server build already announced on this page, so several streams tell it once */
let announcedBuild: string | null = null;

function urlFor(campaignId: string | null): string {
  return campaignId ? `/api/events?campaign=${encodeURIComponent(campaignId)}` : '/api/events';
}

function open(key: string, campaignId: string | null): Connection {
  const source = new EventSource(urlFor(campaignId));
  const connection: Connection = { source, listeners: new Set(), wasOpen: false };

  source.addEventListener('open', () => {
    // A reopened stream may have missed signals: everyone reloads once.
    if (connection.wasOpen) connection.listeners.forEach((listener) => listener.onChange(null));
    connection.wasOpen = true;
  });
  source.addEventListener('change', (event) => {
    let signal: ChangeSignal | null;
    try {
      signal = parseChangeSignal(JSON.parse((event as MessageEvent<string>).data));
    } catch {
      return;
    }
    if (!signal) return;
    for (const listener of connection.listeners) {
      if (listener.tables.includes(signal.table)) listener.onChange(signal);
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
    window.dispatchEvent(new CustomEvent(NEW_BUILD_EVENT));
  });
  source.addEventListener('revoked', () => {
    window.dispatchEvent(new CustomEvent(REVOKED_EVENT, { detail: { campaign: campaignId } }));
  });
  source.addEventListener('error', () => {
    // 401/403/503 close the stream for good; EventSource retries otherwise.
    if (source.readyState === EventSource.CLOSED) connections.delete(key);
  });

  connections.set(key, connection);
  return connection;
}

/**
 * Subscribes to signals of the signed-in user and, with `campaignId`, of a
 * campaign. Returns the unsubscribe function.
 */
export function subscribeRealtime(campaignId: string | null, listener: RealtimeListener): () => void {
  if (typeof window === 'undefined' || typeof EventSource === 'undefined') return () => {};
  const key = campaignId ?? 'user';
  const connection = connections.get(key) ?? open(key, campaignId);
  connection.listeners.add(listener);
  return () => {
    connection.listeners.delete(listener);
    if (connection.listeners.size === 0) {
      connection.source.close();
      if (connections.get(key) === connection) connections.delete(key);
    }
  };
}
