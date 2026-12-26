/**
 * A fight a DM role handed over, taken over by the owner's browser (plan
 * 20261221_plan_next_stage/02_interface_polish.md, phase 3). It may wait for
 * days, and the sheet goes on meanwhile: a trap, a rest, the next fight, a
 * new level, or this browser booked the fight itself. So the fight's changes
 * are booked on the sheet as it is, by the same rules and the same marker as
 * everywhere else: what is booked already counts no second time, and damage,
 * death saves and temporary hit points come out in their order. Pure.
 */
import { currentHp, isDead, setDeathSaves, type CharacterPlayState, type PlayLimits } from '../play/state';
import type { TrackFields } from '../play/encounterTrack';
import type { HandedOver } from './handedEffects';
import { markerOf, settledFight } from './markers';
import { bookEffects } from './pcSync';
import { applyOwn, ownChange, sameTrackFields, trackFields, withTrackFields } from './pcTrack';

/** What the DM role changed itself: its values where the sheet agrees with what it saw, otherwise the difference */
function withEdit(state: CharacterPlayState, limits: PlayLimits, { fought, to }: { fought: TrackFields; to: TrackFields }): CharacterPlayState {
  if (sameTrackFields(trackFields(state), fought)) return withTrackFields(state, to);
  const alive = !isDead(withTrackFields(state, to));
  // A death the DM role took back: healing alone would leave the character dead
  const base = isDead(state) && alive ? withTrackFields(state, { ...trackFields(state), damage: to.damage, deathSaves: to.deathSaves, exhaustion: Math.min(state.exhaustion ?? 0, to.exhaustion) }) : state;
  const change = ownChange(0, base === state ? fought : { ...fought, damage: to.damage, deathSaves: to.deathSaves, exhaustion: to.exhaustion }, to);
  return change ? applyOwn(base, limits, change) : base;
}

export function takeOver(state: CharacterPlayState, limits: PlayLimits, encounterId: string, handed: HandedOver): CharacterPlayState {
  // The marker of a fight taken over lies behind its last event
  if ((markerOf(state, encounterId)?.seq ?? 0) > handed.seq) return state;
  const booked = bookEffects(state, limits, encounterId, handed).state;
  const next = handed.edit ? withEdit(booked, limits, handed.edit) : booked;
  const { successes, failures } = next.deathSaves;
  // A new level meanwhile brings hit points: nobody keeps death saves above 0
  const clear = successes + failures > 0 && failures < 3 && currentHp(next, limits) > 0;
  // The fight booked last before stays that one with its track: for it, what came from here is a change on the sheet
  const { encounter: _encounter, fights: _fights, ...values } = clear ? setDeathSaves(next, 0, 0) : next;
  const markers = { ...(state.encounter ? { encounter: state.encounter } : {}), ...(state.fights ? { fights: state.fights } : {}) };
  return settledFight({ ...values, ...markers }, encounterId, handed.seq + 1);
}
