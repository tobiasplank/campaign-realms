/**
 * Browser side of running encounters (phase P5d): loading the running
 * encounter, encrypting and appending events, starting and ending. Scope
 * 'all' events use the campaign key, scope 'gm' events the DM key.
 */
import { decryptCampaignMessage, encryptCampaignMessage } from '../crypto/campaignCrypto';
import type { Identity } from '../crypto/identity';
import { ensureCampaignKeys, loadOlderCampaignKeys, type CampaignKeys } from '../campaign/keys';
import { COMBATANTS_MAX, EVENT_VERSION, eventProblem, parseEventBody, type DmEvent, type EncounterEvent, type EventScope, type PublicEvent } from './events';
import type { Authority } from './state';
import { fetchWire } from '../api/client';
import { arr, bool, int, looseObject, nullable, obj, oneOf, record, str, type Parser } from '../api/wire';
import type { PlayRequestEnvelope } from '../play/requests';

export interface RunningEncounter {
  id: string;
  startedAt: string;
  startedBy: string | null;
}

/** The encounter that ended last, shown on the end screen (plan G7) */
export interface EndedEncounter extends RunningEncounter {
  endedAt: string;
}

/** A paused encounter (plan 20261221_plan_next_stage/02, phase 4) */
export interface PausedEncounter {
  id: string;
  startedAt: string;
  pausedAt: string;
}

/** An ended encounter one of the reader's own characters hasn't taken over yet (plan 20261221_plan_next_stage/02, phase 3) */
export interface UnbookedEncounter {
  id: string;
  characterId: string;
  startedAt: string;
  endedAt: string;
  /** The fight's last event number: what the owner's browser confirms */
  lastSeq: number;
}

/** An unbooked encounter with its events */
export interface UnbookedFight extends UnbookedEncounter {
  loaded: LoadedEncounter;
}

/**
 * Whether a character took over an ended fight: `booked` by the owner's
 * browser, `waiting` handed over by a DM role and not applied yet, `applied`
 * handed over and applied, `missing` neither
 */
export const BOOKING_STATES = ['booked', 'waiting', 'applied', 'missing'] as const;
export type BookingState = (typeof BOOKING_STATES)[number];

/** A paused encounter with its events */
export interface PausedFight extends PausedEncounter {
  loaded: LoadedEncounter;
}

/** A pause as the server sends it */
export interface PauseWire {
  seq: number;
  pausedAt: string;
  resumedAt: string | null;
  dmIds: string[];
  owners: Record<string, string>;
}

export interface EncounterEnvelope {
  seq: number;
  authorId: string | null;
  scope: EventScope;
  keyVersion: number;
  iv: string;
  ciphertext: string;
  createdAt: string;
}

export interface LoadedEncounter {
  encounter: RunningEncounter | null;
  /** Without a running encounter: the one that ended last; `events` are its events */
  ended: EndedEncounter | null;
  /** Every paused encounter of the campaign, the latest first */
  paused: PausedEncounter[];
  /** Ended encounters the reader's own characters haven't taken over, the one that ended first at the front */
  unbooked: UnbookedEncounter[];
  events: EncounterEvent[];
  authority: Authority;
  /** Events the reader holds no key for or that don't parse */
  unreadable: number;
}

export class EncounterError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** The server's localized text, when it sent one */
    readonly shown: string | null = null,
  ) {
    super(message);
    this.name = 'EncounterError';
  }
}

/** What to tell the member: the server's text (paused, another fight runs, ...) or `fallback` */
export const encounterErrorText = (err: unknown, fallback: string): string => (err instanceof EncounterError && err.shown ? err.shown : fallback);

const url = (campaignId: string, query = '') => `/api/campaigns/${campaignId}/encounters${query}`;

const request = <T>(campaignId: string, init: RequestInit | undefined, parser: Parser<T>, query = ''): Promise<T> =>
  fetchWire(url(campaignId, query), init, parser, (status, message) => new EncounterError(status, message ?? 'request failed', message ?? null), { requireSuccess: true });

const done = looseObject({});

const parseEnvelope: Parser<EncounterEnvelope> = obj({ seq: int, authorId: nullable(str), scope: oneOf(['all', 'gm'] as const), keyVersion: int, iv: str, ciphertext: str, createdAt: str });

const parseLoaded = looseObject({
  encounter: nullable(obj({ id: str, startedAt: str, startedBy: nullable(str) })),
  ended: nullable(obj({ id: str, startedAt: str, startedBy: nullable(str), endedAt: str })),
  paused: arr(obj({ id: str, startedAt: str, pausedAt: str })),
  unbooked: arr(obj({ id: str, characterId: str, startedAt: str, endedAt: str, lastSeq: int })),
  pauses: arr(obj({ seq: int, pausedAt: str, resumedAt: nullable(str), dmIds: arr(str), owners: record(str) })),
  events: arr(parseEnvelope),
  dmIds: arr(str),
  owners: record(str),
});

/** The running fight's id, readable without the vault */
export async function fetchRunningId(campaignId: string): Promise<string | null> {
  return (await request(campaignId, undefined, parseLoaded)).encounter?.id ?? null;
}

/** An ended fight of the history: ids and times are plaintext, its report is campaign content (S1b) */
export interface PastFight {
  id: string;
  startedAt: string;
  endedAt: string;
  /** False for fights from before confirmations existed (`FightBookings.tracked`) */
  tracked: boolean;
}

/** The campaign's ended fights, newest first; `unconfirmed` (DM roles): those somebody hasn't taken over yet */
export async function loadPastFights(campaignId: string): Promise<{ fights: PastFight[]; unconfirmed: string[] }> {
  const { fights, unconfirmed } = await request(campaignId, undefined, looseObject({ fights: arr(obj({ id: str, startedAt: str, endedAt: str, tracked: bool })), unconfirmed: arr(str) }), '?history=1');
  return { fights, unconfirmed };
}

export interface FightBookings {
  /** False for fights from before confirmations existed: nobody can tell who took them over */
  tracked: boolean;
  lastSeq: number;
  bookings: { characterId: string; state: BookingState }[];
}

/** DM roles: who took over the result of an ended fight */
export const loadBookings = (campaignId: string, encounterId: string): Promise<FightBookings> =>
  request(campaignId, undefined, looseObject({ tracked: bool, lastSeq: int, bookings: arr(obj({ characterId: str, state: oneOf(BOOKING_STATES) })) }), `?bookings=${encodeURIComponent(encounterId)}`);

/** The owner's stored play state contains the ended fight */
export async function confirmBooking(campaignId: string, fight: UnbookedEncounter): Promise<void> {
  await request(campaignId, { method: 'POST', body: JSON.stringify({ action: 'confirm', encounterId: fight.id, characterId: fight.characterId, seq: fight.lastSeq }) }, done);
}

/** DM roles: hands a character the values after the fight; the request and the mark are stored in one step */
export async function handOverResult(campaignId: string, encounterId: string, characterId: string, sealed: PlayRequestEnvelope): Promise<void> {
  const { id, keyVersion, iv, ciphertext } = sealed;
  await request(campaignId, { method: 'POST', body: JSON.stringify({ action: 'handover', encounterId, characterId, requestId: id, keyVersion, iv, ciphertext }) }, done);
}

/** DM roles: removes an ended fight and its report; false while somebody hasn't taken over the result */
export async function deleteEncounter(campaignId: string, encounterId: string, force = false): Promise<boolean> {
  return (await request(campaignId, { method: 'DELETE', body: JSON.stringify({ encounterId, ...(force ? { force } : {}) }) }, looseObject({ deleted: bool }))).deleted;
}

/** One ended fight with the events still stored, to write its report afterwards (S1b) */
export function loadEndedEncounter(campaignId: string, encounterId: string, identity: Identity): Promise<LoadedEncounter> {
  return loadRunningEncounter(campaignId, identity, encounterId);
}

/** Paused and ended fights never change, so each is loaded once per page; gone with the unlocked identity */
const closedFights = new WeakMap<Identity, Map<string, Promise<LoadedEncounter>>>();

/** A paused fight with its events: the owner's browser catches up on it, its card shows round and characters */
export const loadPausedEncounter = (campaignId: string, paused: PausedEncounter, identity: Identity): Promise<LoadedEncounter> => loadClosed(campaignId, paused.id, paused.pausedAt, identity);

function loadClosed(campaignId: string, encounterId: string, closedAt: string, identity: Identity): Promise<LoadedEncounter> {
  const cache = closedFights.get(identity) ?? new Map<string, Promise<LoadedEncounter>>();
  closedFights.set(identity, cache);
  const key = `${encounterId}@${closedAt}`;
  const known = cache.get(key);
  if (known) return known;
  const loading = loadRunningEncounter(campaignId, identity, encounterId);
  cache.set(key, loading);
  loading.catch(() => cache.delete(key));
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

/** The key an event was sealed with: the current one, or an older version from before a key change */
type EventKeys = (scope: EventScope, version: number) => Uint8Array | null;

async function eventKeys(campaignId: string, identity: Identity, keys: CampaignKeys, envelopes: readonly EncounterEnvelope[]): Promise<EventKeys> {
  const current = (scope: EventScope) => (scope === 'all' ? keys.keys.campaign : keys.keys.dm);
  const outdated = envelopes.some((item) => (current(item.scope)?.version ?? item.keyVersion) !== item.keyVersion);
  const older = outdated ? await loadOlderCampaignKeys(campaignId, identity) : null;
  return (scope, version) => {
    const key = current(scope);
    return key?.version === version ? key.key : (older?.get(`${scope === 'all' ? 'campaign' : 'dm'}:${version}`) ?? null);
  };
}

export async function loadRunningEncounter(campaignId: string, identity: Identity, encounterId?: string): Promise<LoadedEncounter> {
  const body = await request(campaignId, undefined, parseLoaded, encounterId ? `?encounter=${encodeURIComponent(encounterId)}` : '');
  const authority: Authority = { dmIds: new Set(body.dmIds), owners: new Map(Object.entries(body.owners)) };
  if (body.pauses.length > 0) authority.pauses = body.pauses.map((item) => ({ ...item, dmIds: new Set(item.dmIds), owners: new Map(Object.entries(item.owners)) }));
  if (body.events.length === 0 && !body.encounter && !body.ended) return { encounter: null, ended: null, paused: body.paused, unbooked: body.unbooked, events: [], authority, unreadable: 0 };
  const keys = await ensureCampaignKeys(campaignId, identity);
  const keyOf = await eventKeys(campaignId, identity, keys, body.events);
  const events: EncounterEvent[] = [];
  let unreadable = 0;
  for (const envelope of body.events) {
    const key = keyOf(envelope.scope, envelope.keyVersion);
    if (!key) {
      unreadable++;
      continue;
    }
    try {
      const event = parseEventBody(await decryptCampaignMessage(key, envelope.ciphertext, envelope.iv), envelope.scope);
      if (event) events.push({ seq: envelope.seq, authorId: envelope.authorId, scope: envelope.scope, createdAt: envelope.createdAt, event });
      else unreadable++;
    } catch {
      unreadable++;
    }
  }
  return { encounter: body.encounter, ended: body.encounter ? null : body.ended, paused: body.paused, unbooked: body.unbooked, events, authority, unreadable };
}

export type OutgoingEvent = { scope: 'all'; event: PublicEvent } | { scope: 'gm'; event: DmEvent };

/** An outgoing event that readers would reject, found before anything was sent (audit WP-16) */
export class EventCheckError extends Error {
  constructor(readonly problem: 'invalid' | 'too-large' | 'too-many') {
    super(problem);
    this.name = 'EventCheckError';
  }
}

/**
 * Checks every event before one is sent: it must parse as its readers parse
 * it and fit the size cap, and the encounter may hold at most
 * `COMBATANTS_MAX` combatants (`present`: those already in it).
 */
export function checkEvents(events: readonly OutgoingEvent[], present = 0): void {
  let joining = 0;
  for (const { scope, event } of events) {
    const problem = eventProblem(event, scope);
    if (problem) throw new EventCheckError(problem);
    if (event.t === 'join') joining += event.combatants.length;
  }
  if (present + joining > COMBATANTS_MAX) throw new EventCheckError('too-many');
}

/** Player characters that join with these events */
const joiningCharacters = (events: readonly OutgoingEvent[]): string[] => [
  ...new Set(events.flatMap(({ event }) => (event.t === 'join' ? event.combatants.flatMap((item) => (item.characterId ? [item.characterId] : [])) : []))),
];

/** Appends events in the given order, after checking all of them */
export async function appendEvents(campaignId: string, encounterId: string, keys: CampaignKeys, events: readonly OutgoingEvent[], present = 0): Promise<void> {
  checkEvents(events, present);
  // The server can't read who joins, and everyone who does must take over the result later (phase 3)
  const characterIds = joiningCharacters(events);
  if (characterIds.length > 0) await request(campaignId, { method: 'POST', body: JSON.stringify({ action: 'register', encounterId, characterIds }) }, done);
  await sendEvents(campaignId, encounterId, keys, events);
}

async function sendEvents(campaignId: string, encounterId: string, keys: CampaignKeys, events: readonly OutgoingEvent[]): Promise<void> {
  for (const { scope, event } of events) {
    const key = scope === 'all' ? keys.keys.campaign : keys.keys.dm;
    if (!key) throw new EncounterError(409, 'key missing');
    const { ciphertext, iv } = await encryptCampaignMessage(key.key, { v: EVENT_VERSION, event });
    await request(campaignId, { method: 'POST', body: JSON.stringify({ action: 'append', encounterId, scope, keyVersion: key.version, iv, ciphertext }) }, done);
  }
}

async function startEncounter(campaignId: string, characterIds: readonly string[]): Promise<string> {
  return (await request(campaignId, { method: 'POST', body: JSON.stringify({ action: 'start', characterIds }) }, looseObject({ id: str }))).id;
}

/** Starts an encounter with its first events; checks them first, so a refused launch leaves no encounter behind */
export async function launchEncounter(campaignId: string, keys: CampaignKeys, events: readonly OutgoingEvent[]): Promise<void> {
  checkEvents(events);
  const encounterId = await startEncounter(campaignId, joiningCharacters(events));
  await sendEvents(campaignId, encounterId, keys, events);
}

export async function endEncounter(campaignId: string, encounterId: string): Promise<void> {
  await request(campaignId, { method: 'POST', body: JSON.stringify({ action: 'end', encounterId }) }, done);
}

export async function pauseEncounter(campaignId: string, encounterId: string): Promise<void> {
  await request(campaignId, { method: 'POST', body: JSON.stringify({ action: 'pause', encounterId }) }, done);
}

export async function resumeEncounter(campaignId: string, encounterId: string): Promise<void> {
  await request(campaignId, { method: 'POST', body: JSON.stringify({ action: 'resume', encounterId }) }, done);
}
