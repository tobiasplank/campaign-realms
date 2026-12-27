/**
 * One loader for the running fight per page (package S4 of
 * documentation/20261223_audit_2a_fixplan.md, finding A2-P-3): the fight, the
 * pill, chat and dashboard and every character's link watch the same load
 * instead of each asking after every event. The first watcher starts it, the
 * last one stops it; loads never overlap. Islands use `useRunningFight`.
 */
import type { Identity } from '../crypto/identity';
import { waitsEarly } from '../api/early';
import { REVOKED_EVENT } from '../realtime/access';
import { subscribeRealtime } from '../realtime/client';
import type { RealtimeTable } from '../realtime/signal';
import { EncounterError, loadRunningEncounter, type LoadedEncounter } from './client';
import { runningFightPath } from '../campaign/paths';
import { isObject } from '../validate';

const TABLES: readonly RealtimeTable[] = ['campaign_encounters', 'campaign_encounter_events', 'campaign_encounter_bookings', 'campaign_encounter_loot', 'campaign_keys', 'campaign_members'];
/** Several events of one action arrive together */
const COLLECT_MS = 250;

/** After a failure it asks again by itself, soon at first, then once a minute */
const RETRY_MS = [5_000, 15_000, 30_000, 60_000] as const;

/** Signed out, or no member any more: asking again would not help */
const DENIED: readonly number[] = [401, 403, 404];

export interface FightSnapshot {
  /** Null while loading */
  loaded: LoadedEncounter | null;
  /** The last load failed; `loaded` is then what was known before, to read but not to act on */
  failed: boolean;
  /** The member may not read the fight any more; nothing of it is kept */
  denied: boolean;
}

export const NO_FIGHT: FightSnapshot = { loaded: null, failed: false, denied: false };
const NO_ACCESS: FightSnapshot = { loaded: null, failed: true, denied: true };

interface LiveFight {
  snapshot: FightSnapshot;
  listeners: Set<() => void>;
  /** Asks again now, or after the load that runs; `done` is called once a load that began afterwards has ended */
  load: (done?: () => void) => void;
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
  /** Who waits for the next load that begins */
  let waiting: (() => void)[] = [];
  /** Counts the answers "no member any more" from the stream, so a load that was under way does not bring the fight back */
  let revoked = 0;
  const tell = () => {
    for (const listener of [...fight.listeners]) listener();
  };
  const onRevoked = (event: Event) => {
    if (!(event instanceof CustomEvent) || !isObject(event.detail) || event.detail.campaign !== campaignId) return;
    revoked++;
    deny();
    tell();
  };
  const deny = () => {
    if (retry !== null) clearTimeout(retry);
    retry = null;
    failures = 0;
    fight.snapshot = NO_ACCESS;
  };
  const run = async () => {
    if (retry !== null) clearTimeout(retry);
    retry = null;
    running = true;
    do {
      again = false;
      const answered = waiting;
      waiting = [];
      const before = revoked;
      try {
        const loaded = await loadRunningEncounter(campaignId, identity);
        if (revoked === before) {
          fight.snapshot = { loaded, failed: false, denied: false };
          failures = 0;
        }
      } catch (err) {
        console.error('[encounters] Loading the running encounter failed:', err);
        if (err instanceof EncounterError && DENIED.includes(err.status)) deny();
        else if (revoked === before) {
          fight.snapshot = { ...fight.snapshot, failed: true };
          failures++;
        }
      }
      tell();
      for (const done of answered) done();
      if (!loadedOnce) {
        loadedOnce = true;
        catchUp();
      }
    } while (again && fight.listeners.size > 0);
    running = false;
    // Nobody watches any more, so no load follows
    for (const done of waiting.splice(0)) done();
    if (failures > 0 && fight.listeners.size > 0) retry = setTimeout(() => load(), RETRY_MS[Math.min(failures, RETRY_MS.length) - 1]);
  };
  const load = (done?: () => void) => {
    if (done) waiting.push(done);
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
  window.addEventListener(REVOKED_EVENT, onRevoked);
  const fight: LiveFight = {
    snapshot: NO_FIGHT,
    listeners: new Set(),
    load,
    stop: () => {
      unsubscribe();
      window.removeEventListener(REVOKED_EVENT, onRevoked);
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

/** The same, and waits until the fight holds the change; also ends when the load fails (`isFightStale` says so then) */
export const reloadedFight = (campaignId: string, userId: string): Promise<void> =>
  new Promise((resolve) => {
    const fight = live.get(keyOf(campaignId, userId));
    if (fight) fight.load(resolve);
    else resolve();
  });

/** The newest state could not be loaded: what a member does now would rest on an old one */
export const isFightStale = (campaignId: string, userId: string): boolean => fightSnapshot(campaignId, userId).failed;
