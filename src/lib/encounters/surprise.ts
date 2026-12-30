/**
 * Who is surprised when an encounter starts (SRD 5.2.1: Initiative with
 * Disadvantage), chosen for a whole side or for single combatants (plan
 * 20261221_plan_next_stage/02_interface_polish.md, phase 3). A seat stands
 * for one combatant to be, before the start gives it its own id; the start
 * (launch.ts) names and numbers its combatants with the same helpers.
 */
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
export const numberedName = (base: string, count: number, index: number): string => (count > 1 ? `${base} ${index}` : base);

interface SeatNames {
  nameOf: (participant: Pick<PreparedParticipant, 'source' | 'ref' | 'label'>) => string;
  /** Active characters of a party */
  membersOf: (partyId: string) => readonly string[];
  /** Null for characters that can't take part */
  characterName: (id: string) => string | null;
}

/** Everyone the start would bring in, in its order; a character stands once, on the side it was named first */
export function surpriseSeats(participants: readonly PreparedParticipant[], { nameOf, membersOf, characterName }: SeatNames): SurpriseSeat[] {
  const seats = new Map<string, SurpriseSeat>();
  for (const { key, source, ref, side, count, label } of participants) {
    if (source === 'pc' || source === 'party') {
      for (const id of source === 'pc' ? [ref] : membersOf(ref)) {
        const name = characterName(id);
        const seat = characterSeat(id);
        if (name !== null && !seats.has(seat)) seats.set(seat, { id: seat, name, side, source: 'pc', ref: id });
      }
      continue;
    }
    const base = nameOf({ source, ref, ...(label ? { label } : {}) });
    for (let index = 1; index <= count; index++) {
      const id = participantSeat(key, index);
      seats.set(id, { id, name: numberedName(base, count, index), side, source, ref });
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
