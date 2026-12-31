/**
 * One load per page for data several islands need (package S2 of
 * documentation/20261223_audit_2a_fixplan.md, findings A2-P-2 and A2-P-7).
 *
 * `shared` hands callers the running or a fresh earlier load instead of a
 * new request. A load stays fresh only while the page hears of changes: the
 * campaign's live stream (realtime/client.ts) is open, no signal of the
 * load's tables arrived, this page wrote nothing in between and it is not
 * older than `FRESH_MS`. Without a live stream (server, assistant, broken
 * connection) only callers of the same moment share.
 *
 * Results are shared as they are: callers must not change them.
 */
import { dropEarly } from './early';
import type { ChangeSignal, RealtimeTable } from '../realtime/signal';

/** Longest use of a load, in case a signal got lost */
export const FRESH_MS = 60_000;

export interface ShareOptions {
  campaignId: string;
  /** A signal of one of these tables ends the use of the load */
  tables: readonly RealtimeTable[];
  /** Last parts of campaign routes whose writes end the use; missing: writes to every route but `UNRELATED_WRITES` */
  writes?: readonly string[];
}

interface SharedLoad extends ShareOptions {
  promise: Promise<unknown>;
  /** When the answer arrived; null while it runs */
  loadedAt: number | null;
}

/** Writes that change nothing any shared load holds, and are frequent */
const UNRELATED_WRITES: readonly string[] = ['dashboard', 'messages', 'logs', 'wiki-reads', 'planning-live', 'map-drawing-live'];

const loads = new Map<string, SharedLoad>();
/** Campaigns whose live stream is open */
const live = new Set<string>();

const usable = (load: SharedLoad): boolean => load.loadedAt === null || (live.has(load.campaignId) && Date.now() - load.loadedAt < FRESH_MS);

/** The running or fresh load of `key`, if any */
export function peekShared<T>(key: string): Promise<T> | null {
  const load = loads.get(key);
  if (!load) return null;
  if (usable(load)) return load.promise as Promise<T>;
  loads.delete(key);
  return null;
}

/** Starts sharing a load; a failed one is never handed out again */
export function share<T>(key: string, options: ShareOptions, promise: Promise<T>): Promise<T> {
  const load: SharedLoad = { ...options, promise, loadedAt: null };
  loads.set(key, load);
  promise.then(
    () => {
      load.loadedAt = Date.now();
    },
    () => {
      if (loads.get(key) === load) loads.delete(key);
    },
  );
  return promise;
}

/** The shared load of `key`, or a new one */
export const shared = <T>(key: string, options: ShareOptions, start: () => Promise<T>): Promise<T> => peekShared<T>(key) ?? share(key, options, start());

function drop(matches: (load: SharedLoad) => boolean): void {
  for (const [key, load] of loads) if (matches(load)) loads.delete(key);
}

/** Ends the use of one load, e.g. of a result that asks for another run */
export function dropShared(key: string): void {
  loads.delete(key);
}

const forgetters: (() => void)[] = [];

/** Runs `clear` with `dropAllShared`: for opened data an area keeps beside the shared loads */
export function onForgetShared(clear: () => void): void {
  forgetters.push(clear);
}

/** The vault was locked or the member signed out */
export function dropAllShared(): void {
  loads.clear();
  for (const clear of forgetters) clear();
}

export interface ChangeWatch {
  /** Whether something may have changed since the last question; without a live stream always */
  changed: () => boolean;
  stop: () => void;
}

let watches = 0;

/** For long work that has to notice changes on the way: ends like a shared load would, and asks nobody */
export function watchChanges(options: ShareOptions): ChangeWatch {
  const key = `watch:${(watches += 1)}`;
  const start = () => void share(key, options, Promise.resolve());
  start();
  return {
    changed: () => {
      if (peekShared(key)) return false;
      start();
      return true;
    },
    stop: () => dropShared(key),
  };
}

/** The live stream of a campaign opened or was lost. After a gap everything loads again. */
export function setCampaignLive(campaignId: string, open: boolean): void {
  if (open) {
    live.add(campaignId);
    return;
  }
  live.delete(campaignId);
  drop((load) => load.campaignId === campaignId);
}

/** Nothing loaded for the campaign so far is used again */
export function campaignChanged(campaignId: string): void {
  dropEarly();
  drop((load) => load.campaignId === campaignId);
}

/** A change signal arrived; runs before the islands hear of it, so their reload asks the server */
export function sharedChanged(signal: ChangeSignal): void {
  dropEarly();
  drop((load) => (signal.campaign === null || load.campaignId === signal.campaign) && load.tables.includes(signal.table));
}

const CAMPAIGN_ROUTE = /^\/api\/campaigns\/([0-9a-f-]{36})(?:\/([a-z-]+))?/;

/**
 * This page wrote through the API. A refused write means that what the page
 * holds is out of date, so nothing of the campaign is used again; writes to
 * other routes (a character, the account) may touch any campaign.
 */
export function sharedWritten(url: string, ok: boolean): void {
  const [, campaignId, route = ''] = CAMPAIGN_ROUTE.exec(url) ?? [];
  if (ok && UNRELATED_WRITES.includes(route)) return;
  dropEarly();
  drop((load) => {
    if (campaignId && load.campaignId !== campaignId) return false;
    return !ok || !campaignId || !load.writes || load.writes.includes(route);
  });
}
