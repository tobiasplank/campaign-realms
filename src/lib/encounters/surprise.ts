/**
 * Who is surprised when an encounter starts (SRD 5.2.1: Initiative with
 * Disadvantage), chosen for a whole side or for single combatants (plan
 * 20261221_plan_next_stage/02_interface_polish.md, phase 3). A seat stands
 * for one combatant to be, before the start gives it its own id; the start
 * (launch.ts) names and numbers its combatants with the same helpers.
 */
import { isLate, isSecretlyLate } from './latecomers';
import { ENCOUNTER_SIDES, type EncounterSide } from './sides';
import type { ParticipantSource, PreparedParticipant } from './prepared';

export interface SurpriseSeat {
  id: string;
  name: string;
  side: EncounterSide;
  source: Exclude<ParticipantSource, 'party'>;
  /** Id or slug of the source; of a character its id */
  ref: string;
}

export const characterSeat = (characterId: string): string => `pc:${characterId}`;
/** The n-th combatant (from 1) of a participant that is no character */
export const participantSeat = (key: string, index: number): string => `${key}#${index}`;
/** "Goblin 2" of several, "Ogre" of one */
const numberedName = (base: string, count: number, index: number): string => (count > 1 ? `${base} ${index}` : base);

/**
 * Names the n-th combatant of a participant. Those of one name on one side
 * are numbered on, also when some of them come later; secret reinforcements
 * count apart, so the numbers of the others don't tell of them.
 */
export function numberedNames(participants: readonly PreparedParticipant[], baseOf: (participant: PreparedParticipant) => string): (participant: PreparedParticipant, index: number) => string {
  const kindOf = (item: PreparedParticipant) => JSON.stringify([baseOf(item), item.side, item.faction ?? null, isSecretlyLate(item)]);
  const totals = new Map<string, number>();
  const before = new Map<string, number>();
  for (const item of participants) {
    if (item.source === 'pc' || item.source === 'party') continue;
    const total = totals.get(kindOf(item)) ?? 0;
    before.set(item.key, total);
    totals.set(kindOf(item), total + item.count);
  }
  return (item, index) => numberedName(baseOf(item), totals.get(kindOf(item)) ?? item.count, (before.get(item.key) ?? 0) + index);
}

interface SeatNames {
  nameOf: (participant: Pick<PreparedParticipant, 'source' | 'ref' | 'label'>) => string;
  /** Active characters of a party */
  membersOf: (partyId: string) => readonly string[];
  /** Null for characters that can't take part */
  characterName: (id: string) => string | null;
}

/** Everyone the start would bring in, in its order; a character stands once, on the side it was named first. Whoever comes later is never surprised by it. */
export function surpriseSeats(participants: readonly PreparedParticipant[], { nameOf, membersOf, characterName }: SeatNames): SurpriseSeat[] {
  const seats = new Map<string, SurpriseSeat>();
  const numbered = numberedNames(participants, (item) => nameOf({ source: item.source, ref: item.ref, ...(item.label ? { label: item.label } : {}) }));
  const taken = new Set<string>();
  for (const participant of participants) {
    const { key, source, ref, side, count } = participant;
    if (source === 'pc' || source === 'party') {
      for (const id of source === 'pc' ? [ref] : membersOf(ref)) {
        const name = characterName(id);
        const seat = characterSeat(id);
        if (taken.has(seat)) continue;
        taken.add(seat);
        if (name !== null && !isLate(participant)) seats.set(seat, { id: seat, name, side, source: 'pc', ref: id });
      }
      continue;
    }
    if (isLate(participant)) continue;
    for (let index = 1; index <= count; index++) {
      const id = participantSeat(key, index);
      seats.set(id, { id, name: numbered(participant, index), side, source, ref });
    }
  }
  return [...seats.values()];
}

export interface SeatSide {
  side: EncounterSide;
  seats: SurpriseSeat[];
  /** Everyone of the side is surprised */
  all: boolean;
}

/** The sides that have somebody */
export const seatSides = (seats: readonly SurpriseSeat[], surprised: ReadonlySet<string>): SeatSide[] =>
  ENCOUNTER_SIDES.flatMap((side) => {
    const own = seats.filter((seat) => seat.side === side);
    return own.length > 0 ? [{ side, seats: own, all: own.every((seat) => surprised.has(seat.id)) }] : [];
  });

/** The choice with some seats switched on or off */
export function withSeats(surprised: ReadonlySet<string>, ids: readonly string[], on: boolean): Set<string> {
  const next = new Set(surprised);
  for (const id of ids) if (on) next.add(id);
    else next.delete(id);
  return next;
}
