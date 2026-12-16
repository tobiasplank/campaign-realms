/**
 * Books changes DM roles make to a player character in a running encounter
 * into its play state (phase P6b). Pure: the owner's browser calls it with
 * the decrypted events; the play state remembers the last booked event, so
 * each change counts once even with several tabs or a later visit.
 */
import { applyDamage, applyDeathSave, correctDeath, currentHp, heal, isDead, isDying, setCondition, setExhaustion, setTempHp, type CharacterPlayState, type PlayLimits } from '../play/state';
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
    switch (effect.change) {
      case 'damage':
        next = applyDamage(next, limits, effect.amount, effect.critical);
        break;
      case 'heal':
        next = heal(next, limits, effect.amount);
        break;
      case 'revive':
        next = correctDeath(next, limits, effect.amount, effect.lower);
        break;
      case 'temp':
        next = setTempHp(next, effect.amount);
        break;
      case 'condition':
        next = setCondition(next, effect.condition, effect.on);
        break;
      case 'deathsave':
        next = applyDeathSave(next, limits, effect.die);
        break;
      case 'exhaustion':
        next = setExhaustion(next, (next.exhaustion ?? 0) + 1);
        break;
    }
    booked++;
    last = effect.seq;
  }
  return booked === 0 ? { state, booked } : { state: { ...next, encounter: { id: encounterId, seq: last } }, booked };
}

/** What the owner's browser reports to the encounter */
export function pcHitPoints(state: CharacterPlayState, limits: PlayLimits): PcHitPoints {
  return {
    hp: currentHp(state, limits),
    hpMax: limits.maxHp,
    temp: state.tempHp,
    dying: isDying(state, limits) && !isDead(state),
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
