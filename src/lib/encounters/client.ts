/**
 * Browser side of running encounters (phase P5d): loading the running
 * encounter, encrypting and appending events, starting and ending. Scope
 * 'all' events use the campaign key, scope 'gm' events the DM key.
 */
import { decryptCampaignMessage, encryptCampaignMessage } from '../crypto/campaignCrypto';
import type { Identity } from '../crypto/identity';
import { ensureCampaignKeys, type CampaignKeys } from '../campaign/keys';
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
  events: EncounterEvent[];
  authority: Authority;
  /** Events the reader holds no key for or that don't parse */
  unreadable: number;
}

export class EncounterError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'EncounterError';
  }
}

const url = (campaignId: string, query = '') => `/api/campaigns/${campaignId}/encounters${query}`;

const request = <T>(campaignId: string, init: RequestInit | undefined, parser: Parser<T>, query = ''): Promise<T> =>
  fetchWire(url(campaignId, query), init, parser, (status, message) => new EncounterError(status, message ?? 'request failed'), { requireSuccess: true });

const done = looseObject({});

const parseEnvelope: Parser<EncounterEnvelope> = obj({ seq: int, authorId: nullable(str), scope: oneOf(['all', 'gm'] as const), keyVersion: int, iv: str, ciphertext: str, createdAt: str });

const parseLoaded = looseObject({
  encounter: nullable(obj({ id: str, startedAt: str, startedBy: nullable(str) })),
  ended: nullable(obj({ id: str, startedAt: str, startedBy: nullable(str), endedAt: str })),
  events: arr(parseEnvelope),
  dmIds: arr(str),
  owners: record(str),
});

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

export async function loadRunningEncounter(campaignId: string, identity: Identity, encounterId?: string): Promise<LoadedEncounter> {
  const body = await request(campaignId, undefined, parseLoaded, encounterId ? `?encounter=${encodeURIComponent(encounterId)}` : '');
  const authority: Authority = { dmIds: new Set(body.dmIds), owners: new Map(Object.entries(body.owners)) };
  if (!body.encounter && !body.ended) return { encounter: null, ended: null, events: [], authority, unreadable: 0 };
  const keys = await ensureCampaignKeys(campaignId, identity);
  const events: EncounterEvent[] = [];
  let unreadable = 0;
  for (const envelope of body.events) {
    const key = envelope.scope === 'all' ? keys.keys.campaign : keys.keys.dm;
    if (!key || key.version !== envelope.keyVersion) {
      unreadable++;
      continue;
    }
    try {
      const event = parseEventBody(await decryptCampaignMessage(key.key, envelope.ciphertext, envelope.iv), envelope.scope);
      if (event) events.push({ seq: envelope.seq, authorId: envelope.authorId, scope: envelope.scope, createdAt: envelope.createdAt, event });
      else unreadable++;
    } catch {
      unreadable++;
    }
  }
  return { encounter: body.encounter, ended: body.encounter ? null : body.ended, events, authority, unreadable };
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
