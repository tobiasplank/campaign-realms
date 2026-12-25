/**
 * Events of a running encounter (phase P5d). Each event is one encrypted
 * row of campaign_encounter_events; the state is derived from the list in
 * the browser (state.ts). Scope 'all' events are read by every member,
 * scope 'gm' events (exact monster values, notes) by DM roles only.
 *
 * This file is the entrance (fix plan
 * documentation/20261223_audit_2a_fixplan.md, S9): the envelope and its size
 * stand here, the types in eventTypes.ts and pursuitEvents.ts, the numbers and dice in
 * eventRules.ts, the parsers in eventParts.ts, pursuitParse.ts and eventParse.ts. Other code
 * imports from here.
 */
import { isObject } from '../validate';
import { parseDmEvent, parsePublicEvent } from './eventParse';
import { only } from './eventParts';
import { EVENT_VERSION, type DmEvent, type EventScope, type InitEntry, type JoinedCombatant, type PublicEvent, type StatsEntry } from './eventTypes';

export * from './eventTypes';
export * from './pursuitEvents';
export type { Affected, Complication, ComplicationEvent, Hurdle, IdeaAnswerEvent, IdeaEvent, ObstructEvent, PastEntry, Way } from './complicationEvents';
export * from './eventRules';
export { isPid, parseAttackOption, parseCombatantImage, parseRewardPlan, parseRolledDice } from './eventParts';
export { parseDmEvent, parsePublicEvent } from './eventParse';

/** Plaintext bytes of one event envelope (8 KiB of ciphertext minus the 16-byte GCM tag) */
export const EVENT_BYTES_MAX = 8176;
/** Bytes of list items one chunked event may carry, leaving room for the envelope */
const CHUNK_BYTES = 6000;

const utf8Length = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

/** UTF-8 bytes of an event's envelope as it is encrypted */
export const eventBytes = (event: PublicEvent | DmEvent): number => utf8Length({ v: EVENT_VERSION, event });

/** Why an outgoing event can't be sent, or null when every reader will accept it */
export function eventProblem(event: PublicEvent | DmEvent, scope: EventScope): 'invalid' | 'too-large' | null {
  if (eventBytes(event) > EVENT_BYTES_MAX) return 'too-large';
  return parseEventBody(JSON.parse(JSON.stringify({ v: EVENT_VERSION, event })), scope) ? null : 'invalid';
}

/** Items in chunks that stay below the size cap (one item per chunk at the least) */
function sizeChunks<T>(items: readonly T[]): T[][] {
  const chunks: T[][] = [];
  let current: T[] = [];
  let size = 0;
  for (const item of items) {
    const bytes = utf8Length(item) + 1;
    if (current.length > 0 && size + bytes > CHUNK_BYTES) {
      chunks.push(current);
      current = [];
      size = 0;
    }
    current.push(item);
    size += bytes;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

/** Stats entries in events that stay below the size cap */
export const statsChunks = (entries: readonly StatsEntry[]): StatsEntry[][] => sizeChunks(entries);
/** Joining combatants in events that stay below the size cap (several join events add up) */
export const joinChunks = (combatants: readonly JoinedCombatant[]): JoinedCombatant[][] => sizeChunks(combatants);
/** Initiative rolls in events that stay below the size cap */
export const initChunks = (rolls: readonly InitEntry[]): InitEntry[][] => sizeChunks(rolls);

/** Validates a decrypted envelope for its scope; null when it doesn't parse */
export function parseEventBody(value: unknown, scope: EventScope): PublicEvent | DmEvent | null {
  if (!isObject(value) || value.v !== EVENT_VERSION || !only(value, ['v', 'event'])) return null;
  return scope === 'all' ? parsePublicEvent(value.event) : parseDmEvent(value.event);
}
