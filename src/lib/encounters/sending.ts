/**
 * Browser side of running encounters, the writing half (phase P5d): checking,
 * encrypting and appending events, starting, pausing and ending. Apart from
 * client.ts so pages that only show a fight don't load it.
 */
import type { CampaignKeys } from '../campaign/keys';
import { int, looseObject, str } from '../api/wire';
import { encryptCampaignMessage } from '../crypto/campaignCrypto';
import { tellsOfReserve } from './arrivals';
import { done, EncounterError, request, type OutgoingEvent } from './client';
import { COMBATANTS_MAX, EVENT_VERSION, eventProblem, type DmEvent, type EncounterEvent, type EncounterResult, type PublicEvent } from './events';
import type { EncounterState } from './stateTypes';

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
 * `COMBATANTS_MAX` combatants (`present`: those already in it, a secret
 * reserve too; one of them that joins for everyone counts once).
 */
export function checkEvents(events: readonly OutgoingEvent[], present: ReadonlySet<string> = new Set()): void {
  const all = new Set(present);
  for (const { scope, event } of events) {
    const problem = eventProblem(event, scope);
    if (problem) throw new EventCheckError(problem);
    if (event.t === 'join' || event.t === 'reserve') for (const { pid } of event.combatants) all.add(pid);
  }
  if (all.size > COMBATANTS_MAX) throw new EventCheckError('too-many');
}

/** Player characters that join with these events */
export const joiningCharacters = (events: readonly Pick<EncounterEvent, 'event'>[]): string[] => [
  ...new Set(events.flatMap(({ event }) => (event.t === 'join' ? event.combatants.flatMap((item) => (item.characterId ? [item.characterId] : [])) : []))),
];

/** Appends events in the given order, after checking all of them; resolves to the number of the last one */
export async function appendEvents(campaignId: string, encounterId: string, keys: CampaignKeys, events: readonly OutgoingEvent[], state?: Pick<EncounterState, 'combatants' | 'reserve'>): Promise<number> {
  checkEvents(events, new Set([...(state?.combatants ?? []), ...(state?.reserve ?? []).map(({ item }) => item)].map((item) => item.pid)));
  // The last guard behind the views, which never offer them
  if (state && tellsOfReserve(events, state)) throw new EventCheckError('invalid');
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

/** What moves the fight on for everyone and is worked out from its course so far */
const COURSE_EVENTS: ReadonlySet<string> = new Set<PublicEvent['t'] | DmEvent['t']>(['turn', 'join', 'arrive', 'inits', 'order', 'lobbymode', 'pursuit', 'roundend', 'tabledie']);
export const movesCourse = (events: readonly OutgoingEvent[]): boolean => events.some(({ event }) => COURSE_EVENTS.has(event.t));
