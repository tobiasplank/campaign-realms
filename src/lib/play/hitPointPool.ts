/**
 * What the window for damage and healing (HitPointDialog.tsx) reads and
 * changes: the hit points of a character or of one of its companions, with
 * the outcome of an amount before it counts (redesign, stage 6).
 */
import { companionHp, damageCompanion, healCompanion, setCompanionTempHp, type CompanionPlay } from './companions';
import { applyDamage, currentHp, heal, isDying, setTempHp, type CharacterPlayState, type PlayLimits } from './state';

export type HitPointChange = 'damage' | 'heal' | 'temp';

export interface HitPointPool {
  hp: number;
  temp: number;
  max: number;
  /** A hit now counts as a failed death save */
  dying: boolean;
  /** What an amount does, null where it changes nothing */
  after: (kind: HitPointChange, amount: number, critical: boolean) => { hp: number; temp: number; apply: () => void } | null;
  clearTemp: () => void;
}

/** `creature`: stat blocks make no death saves, so no hit at 0 hit points counts twice */
export function characterPool(state: CharacterPlayState, limits: PlayLimits, onChange: (next: CharacterPlayState) => void, creature = false): HitPointPool {
  const dying = isDying(state, limits) && !creature;
  return {
    hp: currentHp(state, limits),
    temp: state.tempHp,
    max: limits.maxHp,
    dying,
    after: (kind, amount, critical) => {
      if (amount <= 0) return null;
      const next = kind === 'damage' ? applyDamage(state, limits, amount, dying && critical) : kind === 'heal' ? heal(state, limits, amount) : amount > state.tempHp ? setTempHp(state, amount) : state;
      return next === state ? null : { hp: currentHp(next, limits), temp: next.tempHp, apply: () => onChange(next) };
    },
    clearTemp: () => onChange(setTempHp(state, 0)),
  };
}

/** A companion falls at 0 hit points and makes no death saves */
export function companionPool(play: CompanionPlay, maxHp: number, onChange: (next: CompanionPlay) => void): HitPointPool {
  const hp = companionHp(play, maxHp);
  return {
    hp,
    temp: play.tempHp,
    max: maxHp,
    dying: false,
    after: (kind, amount) => {
      if (amount <= 0 || (kind === 'temp' && amount <= play.tempHp)) return null;
      const next = kind === 'damage' ? damageCompanion(play, maxHp, amount) : kind === 'heal' ? healCompanion(play, amount) : setCompanionTempHp(play, amount);
      const after = { hp: companionHp(next, maxHp), temp: next.tempHp };
      return after.hp === hp && after.temp === play.tempHp ? null : { ...after, apply: () => onChange(next) };
    },
    clearTemp: () => onChange(setCompanionTempHp(play, 0)),
  };
}
