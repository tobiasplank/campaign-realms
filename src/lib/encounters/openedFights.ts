/**
 * Fights this page has opened already (package S4 of
 * documentation/20261223_audit_2a_fixplan.md, finding A2-P-3): events never
 * change, so a page asks only for those after the last one it knows and opens
 * only these. What may change with every answer (roles, owners, pauses) is
 * taken from the newest one. Gone with the keys (`forgetCampaignKeys`).
 *
 * Lists are shared between the islands of a page and never changed in place.
 */
import { onForgetShared } from '../api/shared';
import type { EncounterEnvelope } from './client';
import type { SeenCopies } from './eventCopies';
import type { EncounterEvent } from './events';
import { deriveState, type Authority, type EncounterState } from './state';

export interface OpenedFight {
  events: readonly EncounterEvent[];
  /** Highest event number the server sent, readable or not */
  lastSeq: number;
  /** Events the reader held no key for; tried again with every answer */
  locked: readonly EncounterEnvelope[];
  /** Events that don't open or parse and never will */
  damaged: number;
  /** Numbers of events read from a copy (eventCopies.ts) */
  copied?: ReadonlySet<number>;
  /** What was found of the copies while some were missing */
  copies?: SeenCopies;
  /** DM roles get more events than players: a change of the role asks for all again */
  asDm: boolean;
  authority: Authority;
  /** The parts of the answer `authority` was made from */
  authorityText: string;
}

const fights = new Map<string, OpenedFight>();
/** The fight a campaign showed last, by reader and campaign */
const shownLast = new Map<string, string>();
onForgetShared(() => {
  fights.clear();
  shownLast.clear();
});

const keyOf = (userId: string, id: string) => `${userId}:${id}`;

export const openedFight = (userId: string, encounterId: string): OpenedFight | null => fights.get(keyOf(userId, encounterId)) ?? null;
export const lastShownFight = (userId: string, campaignId: string): string | null => shownLast.get(keyOf(userId, campaignId)) ?? null;
export const rememberShownFight = (userId: string, campaignId: string, encounterId: string): void => void shownLast.set(keyOf(userId, campaignId), encounterId);

/** Keeps what a load opened; an answer that was overtaken by a newer one is left out */
export function rememberFight(userId: string, encounterId: string, fight: OpenedFight): void {
  const kept = openedFight(userId, encounterId);
  if (kept && kept.asDm === fight.asDm && kept.lastSeq > fight.lastSeq) return;
  fights.set(keyOf(userId, encounterId), fight);
}

const states = new WeakMap<readonly EncounterEvent[], { authority: Authority; count: number; state: EncounterState }>();

/**
 * `deriveState` once per list of events and authority: every island of a
 * page asks for the state of the same loaded fight. Read only. The count
 * covers callers that append to a list of their own.
 */
export function stateOf({ events, authority }: { events: readonly EncounterEvent[]; authority: Authority }): EncounterState {
  const known = states.get(events);
  if (known && known.authority === authority && known.count === events.length) return known.state;
  const state = deriveState(events, authority);
  states.set(events, { authority, count: events.length, state });
  return state;
}

/** A character in the fight, also where a DM role took it out: what happened before is still booked into its sheet */
export const everOf = ({ combatants, left }: Pick<EncounterState, 'combatants' | 'left'>, characterId: string): { pid: string; reported: number }[] => [...combatants, ...left].filter((item) => item.characterId === characterId);
