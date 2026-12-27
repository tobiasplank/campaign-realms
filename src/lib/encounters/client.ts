/**
 * Browser side of running encounters (phase P5d): loading the running
 * encounter, encrypting and appending events, starting and ending. Scope
 * 'all' events use the campaign key, scope 'gm' events the DM key. Events
 * already opened on this page are kept (openedFights.ts); a load asks for the
 * later ones only. Events from before a key change the reader never got are
 * read from the copies DM roles leave (eventCopies.ts).
 */
import { runningFightPath } from '../campaign/paths';
import { decryptCampaignMessage, encryptCampaignMessage } from '../crypto/campaignCrypto';
import type { Identity } from '../crypto/identity';
import { freeTurn } from '../crypto/turns';
import { ensureCampaignKeys, loadOlderCampaignKeys, type CampaignKeys } from '../campaign/keys';
import { onForgetShared } from '../api/shared';
import { COMBATANTS_MAX, EVENT_VERSION, eventProblem, parseEventBody, type DmEvent, type EncounterEvent, type EncounterResult, type EventScope, type PublicEvent } from './events';
import { lastShownFight, openedFight, rememberFight, rememberShownFight, stateOf, type OpenedFight } from './openedFights';
import type { EventKeys } from './eventCopies';
import type { Authority } from './state';
import { statusTone } from '../ui/serverMessage';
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

/** The latest distribution of the loot of an ended encounter; only DM roles learn of it */
export interface LootHandedOut {
  distributionId: string;
  at: string;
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
  /** DM roles: the latest distribution of its loot; null while nothing was handed out */
  loot: LootHandedOut | null;
  /** Every paused encounter of the campaign, the latest first */
  paused: PausedEncounter[];
  /** Ended encounters the reader's own characters haven't taken over, the one that ended first at the front */
  unbooked: UnbookedEncounter[];
  events: readonly EncounterEvent[];
  authority: Authority;
  /** Events the reader holds no key for or that don't parse */
  unreadable: number;
  /** Those of them that only lack their key; see `readsWhole` */
  locked: number;
  /** Those of `locked` that everyone in the campaign may read; see `readsCourse` */
  lockedPublic: number;
  /** Events read from a copy; missing or empty for everyone who holds every key. See `readsWhole` and `booksFor` */
  copied?: ReadonlySet<number>;
  /** DM roles' browsers are still copying what is locked here */
  preparing?: boolean;
}

/**
 * Whether this browser reads the whole fight, from the events themselves or
 * from copies. Damaged events don't count, nobody can read them.
 */
export const readsAll = ({ locked }: Pick<LoadedEncounter, 'locked'>): boolean => locked === 0;

/**
 * Whether this browser holds every key of the fight. Without one it knows a
 * part of what happened not at all or only from the copy a DM role made, so it
 * does nothing on its own for that fight that is stored elsewhere: no booking,
 * confirmation, hand-over or fight report. Opens by itself once the key is
 * there.
 */
export const readsWhole = (loaded: Pick<LoadedEncounter, 'locked' | 'copied'>): boolean => readsAll(loaded) && !loaded.copied?.size;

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
  const { combatants, pcEffects } = stateOf(loaded);
  const pids = new Set(combatants.filter((item) => item.characterId === characterId).map((item) => item.pid));
  return !pcEffects.some((effect) => pids.has(effect.pid) && (copied.has(effect.seq) || copied.has(effect.born) || copied.has(effect.rev)));
}

/**
 * Whether this browser knows the course of the fight: turns, rounds and
 * initiative are public events. Without some of them a running fight looks as
 * if it had not begun, and what starts it would set everyone back.
 */
export const readsCourse = ({ lockedPublic }: Pick<LoadedEncounter, 'lockedPublic'>): boolean => lockedPublic === 0;

/** What moves the fight on for everyone and is worked out from its course so far */
const COURSE_EVENTS: ReadonlySet<string> = new Set<PublicEvent['t'] | DmEvent['t']>(['turn', 'inits', 'order', 'lobbymode', 'pursuit', 'roundend', 'tabledie']);
export const movesCourse = (events: readonly OutgoingEvent[]): boolean => events.some(({ event }) => COURSE_EVENTS.has(event.t));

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

/** How to show it: only a failure nobody expects is red and offers "Report bug" (Toaster.astro) */
export const encounterErrorTone = (err: unknown): 'warning' | 'danger' => (err instanceof EncounterError && err.shown ? statusTone(err.status) : 'danger');

const url = (campaignId: string, query = '') => `${runningFightPath(campaignId)}${query}`;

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
}, { after: int, loot: nullable(obj({ distributionId: str, at: str })) });

/** The running fight's id, readable without the vault */
export async function fetchRunningId(campaignId: string): Promise<string | null> {
  return (await request(campaignId, undefined, parseLoaded)).encounter?.id ?? null;
}

/** Whether the encounter is over, whoever ended it; false too when nobody can say */
export const hasEnded = (campaignId: string, encounterId: string): Promise<boolean> =>
  request(campaignId, undefined, parseLoaded, `?encounter=${encounterId}`).then(
    ({ ended }) => ended?.id === encounterId,
    () => false,
  );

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
  /** When their play states were stored last */
  stored: { characterId: string; at: string }[];
}

/** DM roles: who took over the result of an ended fight */
export const loadBookings = (campaignId: string, encounterId: string): Promise<FightBookings> =>
  request(campaignId, undefined, looseObject({ tracked: bool, lastSeq: int, bookings: arr(obj({ characterId: str, state: oneOf(BOOKING_STATES) })), stored: arr(obj({ characterId: str, at: str })) }), `?bookings=${encodeURIComponent(encounterId)}`);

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

/** The key an event was sealed with: the current one, or an older version from before a key change */
async function eventKeys(campaignId: string, identity: Identity, keys: CampaignKeys, envelopes: readonly Pick<EncounterEnvelope, 'scope' | 'keyVersion'>[]): Promise<EventKeys> {
  const current = (scope: EventScope) => (scope === 'all' ? keys.keys.campaign : keys.keys.dm);
  const outdated = envelopes.some((item) => (current(item.scope)?.version ?? item.keyVersion) !== item.keyVersion);
  const older = outdated ? await loadOlderCampaignKeys(campaignId, identity) : null;
  return (scope, version) => {
    const key = current(scope);
    return key?.version === version ? key.key : (older?.get(`${scope === 'all' ? 'campaign' : 'dm'}:${version}`) ?? null);
  };
}

type LoadedWire = ReturnType<typeof parseLoaded>;

/** The authority of an answer; the known one while nothing in it changed, so derived states stay valid */
function authorityOf(body: LoadedWire, known: OpenedFight | null): { authority: Authority; authorityText: string } {
  const authorityText = JSON.stringify([body.dmIds, body.owners, body.pauses]);
  if (known?.authorityText === authorityText) return { authority: known.authority, authorityText };
  const authority: Authority = { dmIds: new Set(body.dmIds), owners: new Map(Object.entries(body.owners)) };
  if (body.pauses.length > 0) authority.pauses = body.pauses.map((item) => ({ ...item, dmIds: new Set(item.dmIds), owners: new Map(Object.entries(item.owners)) }));
  return { authority, authorityText };
}

/** Opens the envelopes; those without a key stay `locked`, a later key may open them */
async function openEvents(campaignId: string, identity: Identity, envelopes: readonly EncounterEnvelope[]): Promise<{ events: EncounterEvent[]; locked: EncounterEnvelope[]; damaged: number }> {
  const events: EncounterEvent[] = [];
  const locked: EncounterEnvelope[] = [];
  let damaged = 0;
  if (envelopes.length === 0) return { events, locked, damaged };
  const keyOf = await eventKeys(campaignId, identity, await ensureCampaignKeys(campaignId, identity), envelopes);
  for (const envelope of envelopes) {
    const key = keyOf(envelope.scope, envelope.keyVersion);
    if (!key) {
      locked.push(envelope);
      continue;
    }
    try {
      const event = parseEventBody(await decryptCampaignMessage(key, envelope.ciphertext, envelope.iv), envelope.scope);
      if (event) events.push({ seq: envelope.seq, authorId: envelope.authorId, scope: envelope.scope, createdAt: envelope.createdAt, event });
      else damaged++;
    } catch {
      damaged++;
    }
  }
  return { events, locked, damaged };
}

/** What the copies say about locked events. A failure leaves them locked; the next load asks again */
async function readCopies(campaignId: string, identity: Identity, encounterId: string, locked: readonly EncounterEnvelope[], known: OpenedFight['copies']) {
  try {
    const keys = await ensureCampaignKeys(campaignId, identity);
    const { openCopies } = await import('./eventCopies');
    const asked = [keys.keys.campaign?.version ?? 0, keys.keys.dm?.version ?? 0, locked.length, locked.at(-1)?.seq ?? 0].join(':');
    return await openCopies(campaignId, encounterId, locked, known ?? null, asked, (items) => eventKeys(campaignId, identity, keys, items));
  } catch (err) {
    console.error('[encounters] Reading copies of events failed:', err);
    return null;
  }
}

/** The running fight (or the one that ended last), or with `encounterId` that paused or ended one */
export async function loadRunningEncounter(campaignId: string, identity: Identity, encounterId?: string): Promise<LoadedEncounter> {
  const reader = identity.userId;
  const ask = (known: { id: string; after: number } | null) => {
    const params = new URLSearchParams({ ...(encounterId ? { encounter: encounterId } : {}), ...(known ? { known: known.id, after: String(known.after) } : {}) }).toString();
    return request(campaignId, undefined, parseLoaded, params && `?${params}`);
  };
  const expected = encounterId ?? lastShownFight(reader, campaignId);
  let known = expected ? openedFight(reader, expected) : null;
  let body = await ask(expected && known && known.lastSeq > 0 ? { id: expected, after: known.lastSeq } : null);
  // Another fight, or a server that sends everything
  if (!body.after) known = null;
  // DM roles read more events than players, also earlier ones
  if (known && known.asDm !== body.dmIds.includes(reader)) {
    known = null;
    body = await ask(null);
  }
  const shown = encounterId ?? body.encounter?.id ?? body.ended?.id ?? null;
  const { authority, authorityText } = authorityOf(body, known);
  const around = { encounter: body.encounter, ended: body.encounter ? null : body.ended, loot: body.loot ?? null, paused: body.paused, unbooked: body.unbooked, authority };
  if (!shown) return { ...around, events: [], unreadable: 0, locked: 0, lockedPublic: 0 };

  const base = known ?? { events: [], lastSeq: 0, locked: [], damaged: 0 };
  const arrived = body.events.filter((item) => item.seq > base.lastSeq);
  const opened = await openEvents(campaignId, identity, [...base.locked, ...arrived]);
  // A late key may open earlier events, so the order is restored
  const copies = opened.locked.length > 0 ? await readCopies(campaignId, identity, shown, opened.locked, known?.copies) : null;
  const found = [...opened.events, ...(copies?.read?.events ?? [])];
  const events = found.length === 0 ? base.events : [...base.events, ...found].sort((a, b) => a.seq - b.seq);
  const locked = copies?.read ? [] : opened.locked;
  const damaged = base.damaged + opened.damaged + (copies?.read?.damaged ?? 0);
  const copied = copies?.read ? new Set([...(known?.copied ?? []), ...copies.read.events.map((item) => item.seq)]) : known?.copied;
  rememberFight(reader, shown, {
    events,
    lastSeq: arrived.at(-1)?.seq ?? base.lastSeq,
    locked,
    damaged,
    asDm: body.dmIds.includes(reader),
    authority,
    authorityText,
    ...(copied ? { copied } : {}),
    ...(copies?.seen ? { copies: copies.seen } : {}),
  });
  if (!encounterId) rememberShownFight(reader, campaignId, shown);
  // Opening a whole fight and drawing it are two steps for the page
  await freeTurn();
  return {
    ...around,
    events,
    unreadable: damaged + locked.length,
    locked: locked.length,
    lockedPublic: locked.filter((item) => item.scope === 'all').length,
    ...(copied ? { copied } : {}),
    ...(copies?.seen?.preparing ? { preparing: true } : {}),
  };
}

/** This browser can read and seal what only DM roles see; a key that hasn't arrived is missing from the record */
export const holdsDmKey = ({ keys }: Pick<CampaignKeys, 'keys'>): boolean => keys.dm !== undefined;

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

/** Appends events in the given order, after checking all of them; resolves to the number of the last one */
export async function appendEvents(campaignId: string, encounterId: string, keys: CampaignKeys, events: readonly OutgoingEvent[], present = 0): Promise<number> {
  checkEvents(events, present);
  // The server can't read who joins, and everyone who does must take over the result later (phase 3)
  const characterIds = joiningCharacters(events);
  if (characterIds.length > 0) await request(campaignId, { method: 'POST', body: JSON.stringify({ action: 'register', encounterId, characterIds }) }, done);
  return sendEvents(campaignId, encounterId, keys, events);
}

async function sendEvents(campaignId: string, encounterId: string, keys: CampaignKeys, events: readonly OutgoingEvent[]): Promise<number> {
  let last = 0;
  for (const { scope, event } of events) {
    const key = scope === 'all' ? keys.keys.campaign : keys.keys.dm;
    if (!key) throw new EncounterError(409, 'key missing');
    const { ciphertext, iv } = await encryptCampaignMessage(key.key, { v: EVENT_VERSION, event });
    last = (await request(campaignId, { method: 'POST', body: JSON.stringify({ action: 'append', encounterId, scope, keyVersion: key.version, iv, ciphertext }) }, looseObject({ seq: int }))).seq;
  }
  return last;
}

async function startEncounter(campaignId: string, characterIds: readonly string[]): Promise<string> {
  return (await request(campaignId, { method: 'POST', body: JSON.stringify({ action: 'start', characterIds }) }, looseObject({ id: str }))).id;
}

/** The first events failed and the encounter could not be removed again: it runs incomplete */
export class IncompleteStartError extends Error {
  constructor(readonly reason: unknown) {
    super('incomplete start');
    this.name = 'IncompleteStartError';
  }
}

/**
 * Starts an encounter with its first events. They are checked first, and when
 * the server refuses one (full storage) the encounter is removed again, so a
 * failed launch leaves no encounter behind; the reason is thrown on.
 */
export async function launchEncounter(campaignId: string, keys: CampaignKeys, events: readonly OutgoingEvent[]): Promise<void> {
  checkEvents(events);
  const encounterId = await startEncounter(campaignId, joiningCharacters(events));
  try {
    await sendEvents(campaignId, encounterId, keys, events);
  } catch (err) {
    await request(campaignId, { method: 'POST', body: JSON.stringify({ action: 'discard', encounterId }) }, done).catch((failed: unknown) => {
      console.error('[encounters] Removing the incomplete encounter failed:', failed);
      throw new IncompleteStartError(err);
    });
    throw err;
  }
}

export async function endEncounter(campaignId: string, encounterId: string): Promise<void> {
  await request(campaignId, { method: 'POST', body: JSON.stringify({ action: 'end', encounterId }) }, done);
}

/** Ends a fight for good, with what the end screen shows. A DM role without the campaign key ends it without these values. */
export async function finishEncounter(campaignId: string, encounterId: string, keys: CampaignKeys, end: { result?: EncounterResult; xp?: number }): Promise<void> {
  if (keys.keys.campaign) await appendEvents(campaignId, encounterId, keys, [{ scope: 'all', event: { t: 'end', ...end } }]);
  await endEncounter(campaignId, encounterId);
}

export async function pauseEncounter(campaignId: string, encounterId: string): Promise<void> {
  await request(campaignId, { method: 'POST', body: JSON.stringify({ action: 'pause', encounterId }) }, done);
}

export async function resumeEncounter(campaignId: string, encounterId: string): Promise<void> {
  await request(campaignId, { method: 'POST', body: JSON.stringify({ action: 'resume', encounterId }) }, done);
}
