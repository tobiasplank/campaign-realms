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
import type { FightEffects } from './handedEffects';
import { markerOf, withMarker } from './markers';
import { ownChange, pcTrack, trackFields, withTrackFields } from './pcTrack';
import { stateOf } from './openedFights';
import type { Authority } from './state';

export interface BookedChanges {
  state: CharacterPlayState;
  /** Changes booked this time */
  booked: number;
}

/** What a fight changed for the character: the one source for its owner's browser and for a DM role that hands the fight over */
export function effectsOf(events: readonly EncounterEvent[], authority: Authority, characterId: string): FightEffects {
  const derived = stateOf({ events, authority });
  const own = derived.combatants.filter((item) => item.characterId === characterId);
  const pids = new Set(own.map((item) => item.pid));
  return {
    effects: derived.pcEffects.filter((effect) => pids.has(effect.pid)).map(({ pid: _pid, ...effect }) => effect),
    pauses: derived.pauses.map((item) => item.seq),
    reported: Math.max(0, ...own.map((item) => item.reported)),
  };
}

export const bookEncounterChanges = (state: CharacterPlayState, limits: PlayLimits, encounterId: string, events: readonly EncounterEvent[], authority: Authority, characterId: string): BookedChanges =>
  bookEffects(state, limits, encounterId, effectsOf(events, authority, characterId));

/**
 * Every pause starts the track again: what came before it is booked with the
 * old track first, then the values now (a rest, a potion or another fight
 * since) are the start for everything after it.
 */
export function bookEffects(state: CharacterPlayState, limits: PlayLimits, encounterId: string, { effects, pauses, reported }: FightEffects): BookedChanges {
  const marker = markerOf(state, encounterId);
  // A play state that lost its marker (left the campaign and came back) goes on after what its owner last reported as booked
  const booked = marker?.seq ?? reported;
  const fresh = effects.filter((effect) => effect.rev > booked);
  if (fresh.length === 0) return { state, booked: 0 };

  let next = state;
  let after = booked;
  // Play states from before S4 kept no track: effects booked until then stay as they are
  let track: EncounterTrack | null = marker?.track ?? null;
  for (const end of [...pauses, Infinity]) {
    const part = effects.filter((effect) => effect.born <= end);
    const due = part.filter((effect) => effect.rev > after);
    if (due.length > 0) {
      const now = trackFields(next);
      track ??= { from: after, start: now, own: [], last: now };
      const change = ownChange(after, track.last, now);
      if (change) track = { ...track, own: [...track.own, change] };
      // Too many own changes: the values now become the new start (older effects can no longer be taken back)
      if (track.own.length > OWN_CHANGES_MAX) track = { from: after, start: now, own: [], last: now };
      const result = pcTrack(next, limits, track.start, track.from, part, track.own);
      after = Math.max(after, ...due.map((effect) => effect.rev));
      track = { ...track, last: result };
      next = withTrackFields(next, result);
    }
    if (end !== Infinity && fresh.some((effect) => effect.born > end) && (track?.from ?? after) < end) {
      const now = trackFields(next);
      track = { from: end, start: now, own: [], last: now };
      after = Math.max(after, end);
    }
  }
  return { state: withMarker(next, { id: encounterId, seq: after, ...(track ? { track } : {}) }), booked: fresh.length };
}

/** The last encounter event booked into the play state, for the owner's report (`applied`) */
export const bookedThrough = (state: CharacterPlayState, encounterId: string): number => markerOf(state, encounterId)?.seq ?? 0;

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
