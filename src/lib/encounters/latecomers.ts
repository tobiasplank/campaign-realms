/**
 * Participants of a prepared encounter who come into the fight in a later
 * round (plan documentation/20261221_plan_next_stage/05_pursuits_and_factions.md,
 * phase 6, house rule): which of them, when, and whether players know of them
 * from the start. What happens in the running fight stands in arrivals.ts. Pure.
 */
import { isCountable, PARTICIPANT_COUNT_MAX, participantKey, type ParticipantSource, type PreparedParticipant } from './prepared';
import { campOf, type EncounterSide } from './sides';

export interface Arrival {
  round: number;
  /** Players read from the start that they come, and when */
  announced: boolean;
}

/** Everyone knows of the characters of players, so nothing is to be kept secret there */
export const canBeSecret = (source: ParticipantSource): boolean => source !== 'pc' && source !== 'party';

export const isLate = (item: Pick<PreparedParticipant, 'arrives'>): boolean => item.arrives !== undefined;

/** One players don't know of before its round is near */
export const isSecretlyLate = ({ source, arrives, announced }: Pick<PreparedParticipant, 'source' | 'arrives' | 'announced'>): boolean => arrives !== undefined && !announced && canBeSecret(source);

/** Reinforcements of the opponents are a secret unless a DM role announces them */
export const announcedAtFirst = ({ source, side }: { source: ParticipantSource; side: EncounterSide }): boolean => !canBeSecret(source) || campOf(side) === 'friend';

/** The same, there from the start or with another arrival */
export function withArrival({ arrives: _arrives, announced: _announced, ...item }: PreparedParticipant, arrival: Arrival | null): PreparedParticipant {
  if (!arrival) return item;
  return { ...item, arrives: arrival.round, ...(arrival.announced && canBeSecret(item.source) ? { announced: true as const } : {}) };
}

/** Alike in everything but their number, so they can stand together */
const isAlike = (a: PreparedParticipant, b: PreparedParticipant): boolean =>
  isCountable(a.source) && a.source === b.source && a.ref === b.ref && a.side === b.side && a.label === b.label && a.faction === b.faction && a.arrives === b.arrives && a.announced === b.announced && a.xp === b.xp && JSON.stringify(a.loot) === JSON.stringify(b.loot);

/** `count` of a participant come at another time than the rest, which stays as it was; they join others who come just like them */
export function moveSome(participants: readonly PreparedParticipant[], key: string, count: number, arrival: Arrival | null, newKey: () => string = participantKey): PreparedParticipant[] {
  const item = participants.find((other) => other.key === key);
  if (!item) return [...participants];
  const all = count >= item.count;
  const moved = withArrival({ ...item, count: Math.min(count, item.count) }, arrival);
  const alike = participants.find((other) => other.key !== key && isAlike(other, moved) && other.count + moved.count <= PARTICIPANT_COUNT_MAX);
  return participants.flatMap((other) => {
    if (other === alike) return [{ ...other, count: other.count + moved.count }];
    if (other !== item) return [other];
    const rest = all ? [] : [{ ...item, count: item.count - moved.count }];
    return alike ? rest : [...rest, all ? moved : { ...moved, key: newKey() }];
  });
}
