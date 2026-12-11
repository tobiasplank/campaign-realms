/**
 * Books changes DM roles make to a player character in a running encounter
 * into its play state (phase P6b). Pure: the owner's browser calls it with
 * the decrypted events; the play state remembers the last booked event, so
 * each change counts once even with several tabs or a later visit.
 */
import { applyDamage, currentHp, heal, isDead, isDying, setTempHp, type CharacterPlayState, type PlayLimits } from '../play/state';
import type { EncounterEvent, PcHitPoints } from './events';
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
  const after = state.encounter?.id === encounterId ? state.encounter.seq : 0;
  let next = state;
  let booked = 0;
  let last = after;
  for (const effect of derived.pcEffects) {
    if (effect.seq <= after || !pids.has(effect.pid)) continue;
    if (effect.change === 'damage') next = applyDamage(next, limits, effect.amount, effect.critical);
    else if (effect.change === 'heal') next = heal(next, limits, effect.amount);
    else next = setTempHp(next, effect.amount);
    booked++;
    last = effect.seq;
  }
  return booked === 0 ? { state, booked } : { state: { ...next, encounter: { id: encounterId, seq: last } }, booked };
}

/** What the owner's browser reports to the encounter */
export function pcHitPoints(state: CharacterPlayState, limits: PlayLimits): PcHitPoints {
  return { hp: currentHp(state, limits), hpMax: limits.maxHp, temp: state.tempHp, dying: isDying(state, limits) && !isDead(state), dead: isDead(state) };
}

export const sameHitPoints = (a: PcHitPoints | null, b: PcHitPoints): boolean =>
  !!a && a.hp === b.hp && a.hpMax === b.hpMax && a.temp === b.temp && a.dying === b.dying && a.dead === b.dead;
