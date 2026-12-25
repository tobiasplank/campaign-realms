/**
 * Browser side of the change signals (phase F3): one EventSource per page
 * and campaign, shared by all islands. Listeners receive parsed signals;
 * after a reconnect they get a `resync` call, because signals sent while the
 * connection was down are lost. Loads that islands share (api/shared.ts)
 * hear of every signal first.
 */
import { ownBuild, parseBuildSignal, parseChangeSignal, type ChangeSignal, type RealtimeTable } from './signal';
import { clientState, parseServerVersions } from '../versions/client';
import { ownVersion } from '../versions/current';
import { announceOutdated, isPageOutdated } from '../versions/outdated';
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
    if (campaignId) setCampaignLive(campaignId, true);
    // A reopened stream may have missed signals: everyone reloads once.
    if (connection.wasOpen) connection.listeners.forEach((listener) => listener.onChange(null));
    else connection.listeners.forEach((listener) => listener.onOpen?.());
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
  source.addEventListener('revoked', () => {
    window.dispatchEvent(new CustomEvent(REVOKED_EVENT, { detail: { campaign: campaignId } }));
  });
  source.addEventListener('error', () => {
    if (campaignId) setCampaignLive(campaignId, false);
    // 401/403/503 close the stream for good; EventSource retries otherwise.
    if (source.readyState === EventSource.CLOSED) connections.delete(key);
  });

  connections.set(key, connection);
  return connection;
}

/** Everything of a campaign loads again, as after a gap in the stream: what the page could not read before opens now */
export function resyncCampaign(campaignId: string): void {
  campaignChanged(campaignId);
  connections.get(campaignId)?.listeners.forEach((listener) => listener.onChange(null));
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
  if (connection.wasOpen) listener.onOpen?.();
  return () => {
    connection.listeners.delete(listener);
    if (connection.listeners.size === 0) {
      connection.source.close();
      if (campaignId) setCampaignLive(campaignId, false);
      if (connections.get(key) === connection) connections.delete(key);
    }
  };
}
