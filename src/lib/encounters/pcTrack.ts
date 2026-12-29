/**
 * A player character's hit point track in a running encounter (plan
 * 20261215_plan_session_one_feedback.md, S4, B1b). Pure: folds the values
 * before the fight, every effect of the fight that still counts and the
 * owner's own changes in order through the play state's rules functions.
 * Taking back an effect, however old, therefore derives the track as if it
 * never happened, death included: the owner's browser books the result as
 * values, never as a heal that a dead character would refuse.
 */
import { addChased, applyDamage, applyDeathSave, correctDeath, currentHp, heal, isDead, isDying, isStable, setCondition, setDeathSaves, setExhaustion, setHitPointsByDm, setTempHp, type CharacterPlayState, type PlayLimits } from '../play/state';
import type { OwnChange, TrackFields } from '../play/encounterTrack';
import type { PcHitPoints } from './events';
import type { OwnEffect } from './stateTypes';

export function trackFields(state: CharacterPlayState): TrackFields {
  return {
    damage: state.damage,
    tempHp: state.tempHp,
    tempMax: state.tempMax,
    deathSaves: { ...state.deathSaves },
    conditions: [...(state.conditions ?? [])],
    exhaustion: state.exhaustion ?? 0,
    ...(state.chased ? { chased: state.chased } : {}),
  };
}

/** The play state with the track's values */
export function withTrackFields(state: CharacterPlayState, fields: TrackFields): CharacterPlayState {
  const { conditions: _conditions, exhaustion: _exhaustion, chased: _chased, ...rest } = state;
  return {
    ...rest,
    damage: fields.damage,
    tempHp: fields.tempHp,
    tempMax: fields.tempMax,
    deathSaves: { ...fields.deathSaves },
    ...(fields.conditions.length > 0 ? { conditions: [...fields.conditions] } : {}),
    ...(fields.exhaustion > 0 ? { exhaustion: fields.exhaustion } : {}),
    ...(fields.chased ? { chased: fields.chased } : {}),
  };
}

export const sameTrackFields = (a: TrackFields, b: TrackFields): boolean =>
  a.damage === b.damage &&
  a.tempHp === b.tempHp &&
  a.tempMax === b.tempMax &&
  a.deathSaves.successes === b.deathSaves.successes &&
  a.deathSaves.failures === b.deathSaves.failures &&
  a.exhaustion === b.exhaustion &&
  (a.chased ?? 0) === (b.chased ?? 0) &&
  [...a.conditions].sort().join() === [...b.conditions].sort().join();

/** What the owner changed between two bookings; null when nothing */
export function ownChange(after: number, before: TrackFields, now: TrackFields): OwnChange | null {
  const change: OwnChange = { after };
  if (now.damage !== before.damage) change.damage = now.damage - before.damage;
  if (now.tempHp !== before.tempHp || now.tempMax !== before.tempMax) change.temp = { tempHp: now.tempHp, tempMax: now.tempMax };
  const successes = now.deathSaves.successes - before.deathSaves.successes;
  const failures = now.deathSaves.failures - before.deathSaves.failures;
  if (successes !== 0 || failures !== 0) change.saves = { successes, failures };
  const on = now.conditions.filter((condition) => !before.conditions.includes(condition));
  const off = before.conditions.filter((condition) => !now.conditions.includes(condition));
  if (on.length > 0) change.on = on;
  if (off.length > 0) change.off = off;
  if (now.exhaustion !== before.exhaustion) change.exhaustion = now.exhaustion - before.exhaustion;
  const chased = (now.chased ?? 0) - (before.chased ?? 0);
  if (chased !== 0) change.chased = chased;
  return Object.keys(change).length > 1 ? change : null;
}

function applyEffect(state: CharacterPlayState, limits: PlayLimits, effect: OwnEffect): CharacterPlayState {
  switch (effect.change) {
    case 'damage':
      return applyDamage(state, limits, effect.amount, effect.critical);
    case 'heal':
      return heal(state, limits, effect.amount);
    case 'temp':
      return setTempHp(state, effect.amount);
    case 'revive':
      return correctDeath(state, limits, effect.amount, effect.lower);
    case 'set':
      return setHitPointsByDm(state, limits, effect);
    case 'condition':
      return setCondition(state, effect.condition, effect.on);
    case 'deathsave':
      return applyDeathSave(state, limits, effect.die);
    case 'exhaustion':
      return effect.chased ? addChased(state) : setExhaustion(state, (state.exhaustion ?? 0) + 1);
  }
}

/**
 * The owner's change folded in again: differences stay differences, so a
 * potion drunk after a hit that is later taken back still heals what it
 * healed. Death saves count only while the character is still dying.
 */
export function applyOwn(state: CharacterPlayState, limits: PlayLimits, change: OwnChange): CharacterPlayState {
  let next = state;
  for (const condition of change.on ?? []) next = setCondition(next, condition, true);
  for (const condition of change.off ?? []) next = setCondition(next, condition, false);
  if (change.exhaustion || change.chased) {
    const chased = (next.chased ?? 0) + (change.chased ?? 0);
    next = setExhaustion(next, (next.exhaustion ?? 0) + (change.exhaustion ?? 0));
    // A rest took the pursuit's levels away, not the others
    const { chased: _chased, ...rest } = next;
    const kept = Math.min(Math.max(0, chased), next.exhaustion ?? 0);
    next = kept > 0 ? { ...rest, chased: kept } : rest;
  }
  if (change.temp) next = { ...next, tempHp: change.temp.tempHp, tempMax: change.temp.tempMax };
  if (change.damage && !isDead(next)) {
    const hp = Math.min(limits.maxHp, Math.max(0, currentHp(next, limits) - change.damage));
    const wasDying = isDying(next, limits);
    next = { ...next, damage: limits.maxHp - hp };
    if (hp > 0 && wasDying) next = { ...next, deathSaves: { successes: 0, failures: 0 } };
  }
  // After the damage: who fell to 0 hit points and then failed saves failed them there
  if (change.saves && isDying(next, limits) && !isDead(next)) next = setDeathSaves(next, next.deathSaves.successes + change.saves.successes, next.deathSaves.failures + change.saves.failures);
  return next;
}

/**
 * The values after `start`, the effects that came to be after `from` and still count, and
 * the owner's changes, in order: an own change comes after every effect up
 * to its `after`
 */
export function pcTrack(base: CharacterPlayState, limits: PlayLimits, start: TrackFields, from: number, effects: readonly OwnEffect[], own: readonly OwnChange[]): TrackFields {
  let state = withTrackFields(base, start);
  const counted = effects.filter((effect) => effect.born > from && !effect.voided).sort((a, b) => a.seq - b.seq);
  let next = 0;
  for (const effect of counted) {
    while (next < own.length && own[next].after < effect.seq) state = applyOwn(state, limits, own[next++]);
    state = applyEffect(state, limits, effect);
  }
  while (next < own.length) state = applyOwn(state, limits, own[next++]);
  return trackFields(state);
}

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
