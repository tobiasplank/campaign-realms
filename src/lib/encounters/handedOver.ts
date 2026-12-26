/**
 * The values a DM role handed over after a fight, taken over by the owner's
 * browser (plan 20261221_plan_next_stage/02_interface_polish.md, phase 3).
 * They may wait for days, and the sheet goes on meanwhile: a trap, a rest,
 * the next fight. Where nothing changed, the values count as they are;
 * otherwise only the difference the fight made is added to what the sheet
 * says now. Pure.
 */
import type { HandedOver } from '../play/requests';
import type { CharacterPlayState, PlayLimits } from '../play/state';
import { markerOf, settledFight } from './markers';
import { applyOwn, ownChange, sameTrackFields, trackFields, withTrackFields } from './pcTrack';

export function takeOver(state: CharacterPlayState, limits: PlayLimits, encounterId: string, { from, fought, to, booked, seq }: HandedOver): CharacterPlayState {
  // This browser booked the fight itself before the values arrived: only what the DM role changed is left
  const start = (markerOf(state, encounterId)?.seq ?? 0) > booked ? fought : from;
  const change = ownChange(0, start, to);
  const next = sameTrackFields(trackFields(state), start) ? withTrackFields(state, to) : change ? applyOwn(state, limits, change) : state;
  return settledFight(next, encounterId, seq);
}
