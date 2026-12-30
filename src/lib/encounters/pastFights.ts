/**
 * Fights that stopped, in the browser: paused and ended ones as an owner's
 * device takes them over, the history (S1b), who took over the result, handing
 * it over and deleting. Apart from client.ts so pages that only show the
 * running fight don't load it.
 */
import { onForgetShared } from '../api/shared';
import { ensureCampaignKeys } from '../campaign/keys';
import { arr, bool, int, looseObject, obj, oneOf, str } from '../api/wire';
import type { Identity } from '../crypto/identity';
import type { PlayRequestEnvelope } from '../play/requests';
import { done, EncounterError, loadRunningEncounter, parseLoaded, readsAll, request, type LoadedEncounter, type PausedEncounter, type PausedFight, type UnbookedEncounter, type UnbookedFight } from './client';
import { everOf, stateOf } from './openedFights';

/** Paused and ended fights never change, so each is loaded once per page and set of keys; gone with the keys */
const closedFights = new Map<string, Promise<LoadedEncounter>>();
onForgetShared(() => closedFights.clear());

/** A paused fight with its events: the owner's browser catches up on it, its card shows round and characters */
export const loadPausedEncounter = (campaignId: string, paused: PausedEncounter, identity: Identity): Promise<LoadedEncounter> => loadClosed(campaignId, paused.id, paused.pausedAt, identity);

async function loadClosed(campaignId: string, encounterId: string, closedAt: string, identity: Identity): Promise<LoadedEncounter> {
  // A key that arrives later opens more of the same fight
  const { keys } = await ensureCampaignKeys(campaignId, identity);
  const key = `${identity.userId}:${encounterId}@${closedAt}:${keys.campaign?.version ?? 0}:${keys.dm?.version ?? 0}`;
  const known = closedFights.get(key);
  if (known) return known;
  const loading = loadRunningEncounter(campaignId, identity, encounterId);
  closedFights.set(key, loading);
  // Copies may still arrive for what is locked
  loading.then((loaded) => !readsAll(loaded) && closedFights.delete(key), () => closedFights.delete(key));
  return loading;
}

/** Every paused fight, the one paused first at the front (the order in which their changes happened) */
export async function loadPausedEncounters(campaignId: string, paused: readonly PausedEncounter[], identity: Identity): Promise<PausedFight[]> {
  const order = [...paused].sort((a, b) => a.pausedAt.localeCompare(b.pausedAt));
  return Promise.all(order.map(async (item) => ({ ...item, loaded: await loadPausedEncounter(campaignId, item, identity) })));
}

/** The ended fights a character hasn't taken over, with their events; one that was deleted meanwhile is left out */
export async function loadUnbookedEncounters(campaignId: string, unbooked: readonly UnbookedEncounter[], identity: Identity): Promise<UnbookedFight[]> {
  const fights = await Promise.all(
    unbooked.map(async (item): Promise<UnbookedFight | null> => {
      try {
        return { ...item, loaded: await loadClosed(campaignId, item.id, item.endedAt, identity) };
      } catch (err) {
        if (err instanceof EncounterError && err.status === 404) return null;
        throw err;
      }
    }),
  );
  return fights.filter((item) => item !== null);
}

/** Running, paused and not yet booked fights: markers of others are no longer needed */
export const openFights = (loaded: LoadedEncounter): Set<string> =>
  new Set([...loaded.paused.map((item) => item.id), ...loaded.unbooked.map((item) => item.id), ...(loaded.encounter ? [loaded.encounter.id] : [])]);

/**
 * Whether the browser of a character's owner may take over what the fight did
 * to it: nothing is booked from a copy. Someone who joined after a key change
 * reads what happened to their own character from the events, the copies are
 * from before their time. When a copy does speak about the character (it left
 * and came back), a DM role hands the values over.
 */
export function booksFor(loaded: LoadedEncounter, characterId: string): boolean {
  if (!readsAll(loaded)) return false;
  const { copied } = loaded;
  if (!copied?.size) return true;
  const state = stateOf(loaded);
  const pids = new Set(everOf(state, characterId).map((item) => item.pid));
  return !state.pcEffects.some((effect) => pids.has(effect.pid) && (copied.has(effect.seq) || copied.has(effect.born) || copied.has(effect.rev)));
}

/** Whether the encounter is over, whoever ended it; false too when nobody can say */
export const hasEnded = (campaignId: string, encounterId: string): Promise<boolean> =>
  request(campaignId, undefined, parseLoaded, `?encounter=${encounterId}`).then(
    ({ ended }) => ended?.id === encounterId,
    () => false,
  );

/** The owner's stored play state contains the ended fight */
export async function confirmBooking(campaignId: string, fight: UnbookedEncounter): Promise<void> {
  await request(campaignId, { method: 'POST', body: JSON.stringify({ action: 'confirm', encounterId: fight.id, characterId: fight.characterId, seq: fight.lastSeq }) }, done);
}

/**
 * Whether a character took over an ended fight: `booked` by the owner's
 * browser, `waiting` handed over by a DM role and not applied yet, `applied`
 * handed over and applied, `missing` neither
 */
export const BOOKING_STATES = ['booked', 'waiting', 'applied', 'missing'] as const;
export type BookingState = (typeof BOOKING_STATES)[number];

/** An ended fight of the history: ids and times are plaintext, its report is campaign content (S1b) */
export interface PastFight {
  id: string;
  startedAt: string;
  endedAt: string;
  /** False for fights from before confirmations existed (`FightBookings.tracked`) */
  tracked: boolean;
}

/** When the loot of a past fight was handed out last, or skipped */
export interface PastLoot {
  id: string;
  at: string;
  skipped: boolean;
}

/** The campaign's ended fights, newest first; for DM roles also those somebody hasn't taken over yet (`unconfirmed`) and whose loot is settled (`loot`) */
export async function loadPastFights(campaignId: string): Promise<{ fights: PastFight[]; unconfirmed: string[]; loot: PastLoot[] }> {
  const { fights, unconfirmed, loot } = await request(campaignId, undefined, looseObject({ fights: arr(obj({ id: str, startedAt: str, endedAt: str, tracked: bool })), unconfirmed: arr(str), loot: arr(obj({ id: str, at: str, skipped: bool })) }), '?history=1');
  return { fights, unconfirmed, loot };
}

export interface FightBookings {
  /** False for fights from before confirmations existed: nobody can tell who took them over */
  tracked: boolean;
  lastSeq: number;
  bookings: { characterId: string; state: BookingState }[];
  /** When their play states were stored last */
  stored: { characterId: string; at: string }[];
}

/** DM roles: who took over the result of an ended fight */
export const loadBookings = (campaignId: string, encounterId: string): Promise<FightBookings> =>
  request(campaignId, undefined, looseObject({ tracked: bool, lastSeq: int, bookings: arr(obj({ characterId: str, state: oneOf(BOOKING_STATES) })), stored: arr(obj({ characterId: str, at: str })) }), `?bookings=${encodeURIComponent(encounterId)}`);

/** DM roles: hands a character the values after the fight; the request and the mark are stored in one step */
export async function handOverResult(campaignId: string, encounterId: string, characterId: string, sealed: PlayRequestEnvelope): Promise<void> {
  const { id, keyVersion, iv, ciphertext } = sealed;
  await request(campaignId, { method: 'POST', body: JSON.stringify({ action: 'handover', encounterId, characterId, requestId: id, keyVersion, iv, ciphertext }) }, done);
}

/** DM roles: nobody hands out the loot of this ended fight any more; refused once someone did. It can still be handed out later */
export async function skipFightLoot(campaignId: string, encounterId: string): Promise<void> {
  await request(campaignId, { method: 'POST', body: JSON.stringify({ action: 'skipLoot', encounterId }) }, done);
}

/** DM roles: removes an ended fight and its report; false while somebody hasn't taken over the result */
export async function deleteEncounter(campaignId: string, encounterId: string, force = false): Promise<boolean> {
  return (await request(campaignId, { method: 'DELETE', body: JSON.stringify({ encounterId, ...(force ? { force } : {}) }) }, looseObject({ deleted: bool }))).deleted;
}

/** One ended fight with the events still stored, to write its report afterwards (S1b) */
export function loadEndedEncounter(campaignId: string, encounterId: string, identity: Identity): Promise<LoadedEncounter> {
  return loadRunningEncounter(campaignId, identity, encounterId);
}
