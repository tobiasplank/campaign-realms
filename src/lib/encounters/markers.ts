/**
 * Which event of which fight a play state booked last (plan
 * 20261221_plan_next_stage/02_interface_polish.md, phase 4). `encounter` is
 * the fight booked last, `fights` the other fights still open (paused ones,
 * and the running one while a paused one is caught up). A fight booked again
 * after another one therefore goes on where it stopped, and no change counts
 * twice.
 */
import { FIGHTS_MAX, type BookedFight, type EncounterMarker } from '../play/state';

interface Booked {
  encounter?: EncounterMarker;
  fights?: BookedFight[];
}

/** The marker of a fight, wherever it is kept; null when nothing of it was booked */
export const markerOf = (state: Booked, encounterId: string): EncounterMarker | null =>
  (state.encounter?.id === encounterId ? state.encounter : state.fights?.find((item) => item.id === encounterId)) ?? null;

/**
 * The play state with `marker` as the fight booked last. The fight before it
 * moves to `fights` without its track: a pause starts the track again.
 * `open` are the running and paused fights; ended ones are forgotten.
 */
export function withMarker<T extends Booked>(state: T, marker: EncounterMarker, open?: ReadonlySet<string>): T {
  const { encounter, fights = [], ...rest } = state;
  const others = [...fights, ...(encounter ? [{ id: encounter.id, seq: encounter.seq }] : [])].filter((item) => item.id !== marker.id && (!open || open.has(item.id))).slice(-FIGHTS_MAX);
  // Everything but the two marker fields is unchanged
  return { ...rest, encounter: marker, ...(others.length > 0 ? { fights: others } : {}) } as unknown as T;
}
