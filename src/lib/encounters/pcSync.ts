/**
 * Books changes DM roles make to a player character in a running encounter
 * into its play state (phase P6b). Pure: the owner's browser calls it with
 * the decrypted events. From S4 on (plan
 * 20261215_plan_session_one_feedback.md) the play state keeps the
 * character's track of the fight (`encounter.track`): the values before it,
 * the owner's own changes since and the values after the last booking. Each
 * booking derives the values again from all of them (`pcTrack`), so a
 * correction or a change taken back counts as if the first never happened,
 * and a DM role's set wins over what the owner changed before booking it.
 */
import { currentHp, isDead, isDying, isStable, type CharacterPlayState, type PlayLimits } from '../play/state';
import { OWN_CHANGES_MAX, type EncounterTrack } from '../play/encounterTrack';
import type { EncounterEvent, PcHitPoints } from './events';
import { ownChange, pcTrack, trackFields, withTrackFields } from './pcTrack';
import { deriveState, type Authority } from './state';

export interface BookedChanges {
  state: CharacterPlayState;
  /** Changes booked this time */
  booked: number;
}

export function bookEncounterChanges(
  state: CharacterPlayState,
  limits: PlayLimits,
  encounterId: string,
  events: readonly EncounterEvent[],
  authority: Authority,
  characterId: string,
): BookedChanges {
  const derived = deriveState(events, authority);
  const pids = new Set(derived.combatants.filter((item) => item.characterId === characterId).map((item) => item.pid));
  const effects = derived.pcEffects.filter((effect) => pids.has(effect.pid));
  const marker = state.encounter?.id === encounterId ? state.encounter : null;
  const after = marker?.seq ?? 0;
  const fresh = effects.filter((effect) => effect.rev > after);
  if (fresh.length === 0) return { state, booked: 0 };
  const now = trackFields(state);
  // Play states from before S4 kept no track: effects booked until then stay as they are
  let track: EncounterTrack = marker?.track ?? { from: after, start: now, own: [], last: now };
  const change = ownChange(after, track.last, now);
  if (change) track = { ...track, own: [...track.own, change] };
  // Too many own changes: the values now become the new start (older effects can no longer be taken back)
  if (track.own.length > OWN_CHANGES_MAX) track = { from: after, start: now, own: [], last: now };
  const result = pcTrack(state, limits, track.start, track.from, effects, track.own);
  const seq = Math.max(after, ...fresh.map((effect) => effect.rev));
  return { state: { ...withTrackFields(state, result), encounter: { id: encounterId, seq, track: { ...track, last: result } } }, booked: fresh.length };
}

/** The last encounter event booked into the play state, for the owner's report (`applied`) */
export const bookedThrough = (state: CharacterPlayState, encounterId: string): number => (state.encounter?.id === encounterId ? state.encounter.seq : 0);

/** What the owner's browser reports to the encounter */
export function pcHitPoints(state: CharacterPlayState, limits: PlayLimits): PcHitPoints {
  return {
    hp: currentHp(state, limits),
    hpMax: limits.maxHp,
    temp: state.tempHp,
    dying: isDying(state, limits) && !isDead(state) && !isStable(state),
    dead: isDead(state),
    conditions: [...(state.conditions ?? [])],
    deathSaves: { ...state.deathSaves },
  };
}

export const sameHitPoints = (a: PcHitPoints | null, b: PcHitPoints): boolean =>
  !!a &&
  a.hp === b.hp &&
  a.hpMax === b.hpMax &&
  a.temp === b.temp &&
  a.dying === b.dying &&
  a.dead === b.dead &&
  a.conditions.join() === b.conditions.join() &&
  a.deathSaves.successes === b.deathSaves.successes &&
  a.deathSaves.failures === b.deathSaves.failures;
