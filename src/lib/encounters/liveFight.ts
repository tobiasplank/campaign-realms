/**
 * One loader for the running fight per page (package S4 of
 * documentation/20261223_audit_2a_fixplan.md, finding A2-P-3): the fight, the
 * pill, chat and dashboard and every character's link watch the same load
 * instead of each asking after every event. The first watcher starts it, the
 * last one stops it; loads never overlap. Islands use `useRunningFight`.
 */
import type { Identity } from '../crypto/identity';
import { waitsEarly } from '../api/early';
import { subscribeRealtime } from '../realtime/client';
import type { RealtimeTable } from '../realtime/signal';
import { loadRunningEncounter, type LoadedEncounter } from './client';
import { runningFightPath } from '../campaign/paths';

const TABLES: readonly RealtimeTable[] = ['campaign_encounters', 'campaign_encounter_events', 'campaign_encounter_bookings', 'campaign_keys', 'campaign_members'];
/** Several events of one action arrive together */
const COLLECT_MS = 250;

/** After a failure it asks again by itself, a few times; then the next signal or the member does */
const RETRY_MS = [5_000, 15_000, 30_000, 60_000] as const;

export interface FightSnapshot {
  /** Null while loading */
  loaded: LoadedEncounter | null;
  /** The last load failed; `loaded` is then what was known before */
  failed: boolean;
}

export const NO_FIGHT: FightSnapshot = { loaded: null, failed: false };

interface LiveFight {
  snapshot: FightSnapshot;
  listeners: Set<() => void>;
  /** Asks again now, or after the load that runs */
  load: () => void;
  stop: () => void;
}

const live = new Map<string, LiveFight>();
const keyOf = (campaignId: string, userId: string) => `${userId}:${campaignId}`;

function start(campaignId: string, identity: Identity): LiveFight {
  let running = false;
  let again = false;
  // The fight page asks for the first answer in its head, before the stream opens: what came in between is asked for once more
  const early = waitsEarly(runningFightPath(campaignId));
  let opened = false;
  let loadedOnce = false;
  const catchUp = () => {
    if (early && opened && loadedOnce) load();
  };
  let timer: ReturnType<typeof setTimeout> | null = null;
  let retry: ReturnType<typeof setTimeout> | null = null;
  let failures = 0;
  const run = async () => {
    if (retry !== null) clearTimeout(retry);
    retry = null;
    running = true;
    do {
      again = false;
      try {
        fight.snapshot = { loaded: await loadRunningEncounter(campaignId, identity), failed: false };
        failures = 0;
      } catch (err) {
        console.error('[encounters] Loading the running encounter failed:', err);
        fight.snapshot = { ...fight.snapshot, failed: true };
        failures++;
      }
      for (const listener of [...fight.listeners]) listener();
      if (!loadedOnce) {
        loadedOnce = true;
        catchUp();
      }
    } while (again && fight.listeners.size > 0);
    running = false;
    if (failures > 0 && failures <= RETRY_MS.length && fight.listeners.size > 0) retry = setTimeout(load, RETRY_MS[failures - 1]);
  };
  const load = () => {
    if (running) again = true;
    else void run();
  };
  const unsubscribe = subscribeRealtime(campaignId, {
    tables: TABLES,
    onChange: () => {
      timer ??= setTimeout(() => {
        timer = null;
        load();
      }, COLLECT_MS);
    },
    onOpen: () => {
      opened = true;
      catchUp();
    },
  });
  const fight: LiveFight = {
    snapshot: NO_FIGHT,
    listeners: new Set(),
    load,
    stop: () => {
      unsubscribe();
      if (timer !== null) clearTimeout(timer);
      if (retry !== null) clearTimeout(retry);
    },
  };
  return fight;
}

/** Calls `listener` after every load of the campaign's fight; returns the way to stop */
export function watchFight(campaignId: string, identity: Identity, listener: () => void): () => void {
  const key = keyOf(campaignId, identity.userId);
  let fight = live.get(key);
  if (!fight) {
    fight = start(campaignId, identity);
    live.set(key, fight);
    fight.load();
  }
  const watched = fight;
  watched.listeners.add(listener);
  return () => {
    watched.listeners.delete(listener);
    if (watched.listeners.size > 0) return;
    watched.stop();
    if (live.get(key) === watched) live.delete(key);
  };
}

export const fightSnapshot = (campaignId: string, userId: string): FightSnapshot => live.get(keyOf(campaignId, userId))?.snapshot ?? NO_FIGHT;

/** Asks at once, after an own change */
export const reloadFight = (campaignId: string, userId: string): void => live.get(keyOf(campaignId, userId))?.load();
