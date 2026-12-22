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
import { arr, int, looseObject, nullable, obj, oneOf, record, str, type Parser } from '../api/wire';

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
}

/** The campaign's ended fights, newest first */
export async function loadPastFights(campaignId: string): Promise<PastFight[]> {
  return (await request(campaignId, undefined, looseObject({ fights: arr(obj({ id: str, startedAt: str, endedAt: str })) }), '?history=1')).fights;
}

/** One ended fight with the events still stored, to write its report afterwards (S1b) */
export function loadEndedEncounter(campaignId: string, encounterId: string, identity: Identity): Promise<LoadedEncounter> {
  return loadRunningEncounter(campaignId, identity, encounterId);
}

/** A paused fight never changes, so each is loaded once per page; gone with the unlocked identity */
const pausedFights = new WeakMap<Identity, Map<string, Promise<LoadedEncounter>>>();

/** A paused fight with its events: the owner's browser catches up on it, its card shows round and characters */
export function loadPausedEncounter(campaignId: string, paused: PausedEncounter, identity: Identity): Promise<LoadedEncounter> {
  const cache = pausedFights.get(identity) ?? new Map<string, Promise<LoadedEncounter>>();
  pausedFights.set(identity, cache);
  const key = `${paused.id}@${paused.pausedAt}`;
  const known = cache.get(key);
  if (known) return known;
  const loading = loadRunningEncounter(campaignId, identity, paused.id);
  cache.set(key, loading);
  loading.catch(() => cache.delete(key));
  return loading;
}

/** Every paused fight, the one paused first at the front (the order in which their changes happened) */
export async function loadPausedEncounters(campaignId: string, paused: readonly PausedEncounter[], identity: Identity): Promise<PausedFight[]> {
  const order = [...paused].sort((a, b) => a.pausedAt.localeCompare(b.pausedAt));
  return Promise.all(order.map(async (item) => ({ ...item, loaded: await loadPausedEncounter(campaignId, item, identity) })));
}

/** The running and paused fights: markers of others are no longer needed */
export const openFights = (loaded: LoadedEncounter): Set<string> => new Set([...loaded.paused.map((item) => item.id), ...(loaded.encounter ? [loaded.encounter.id] : [])]);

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
  if (body.events.length === 0 && !body.encounter && !body.ended) return { encounter: null, ended: null, paused: body.paused, events: [], authority, unreadable: 0 };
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
  return { encounter: body.encounter, ended: body.encounter ? null : body.ended, paused: body.paused, events, authority, unreadable };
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

/** Appends events in the given order, after checking all of them */
export async function appendEvents(campaignId: string, encounterId: string, keys: CampaignKeys, events: readonly OutgoingEvent[], present = 0): Promise<void> {
  checkEvents(events, present);
  for (const { scope, event } of events) {
    const key = scope === 'all' ? keys.keys.campaign : keys.keys.dm;
    if (!key) throw new EncounterError(409, 'key missing');
    const { ciphertext, iv } = await encryptCampaignMessage(key.key, { v: EVENT_VERSION, event });
    await request(campaignId, { method: 'POST', body: JSON.stringify({ action: 'append', encounterId, scope, keyVersion: key.version, iv, ciphertext }) }, done);
  }
}

async function startEncounter(campaignId: string): Promise<string> {
  return (await request(campaignId, { method: 'POST', body: JSON.stringify({ action: 'start' }) }, looseObject({ id: str }))).id;
}

/** Starts an encounter with its first events; checks them first, so a refused launch leaves no encounter behind */
export async function launchEncounter(campaignId: string, keys: CampaignKeys, events: readonly OutgoingEvent[]): Promise<void> {
  checkEvents(events);
  const encounterId = await startEncounter(campaignId);
  await appendEvents(campaignId, encounterId, keys, events);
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
