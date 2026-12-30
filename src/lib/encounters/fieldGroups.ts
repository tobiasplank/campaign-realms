/**
 * The order of the player's fight field (plan
 * 20261229_plan_fight_field.md): what fits now and what comes later. Shown,
 * never enforced, like the rest of the action economy: whatever stands under
 * "later" can still be chosen. Pure.
 */
import type { ActionCost } from './events';
import type { AttackRecord } from './state';

export type FieldGroup = 'now' | 'later';

/** The actor's place in the round */
export interface FieldTurn {
  /** It is the actor's turn */
  own: boolean;
  /** What the actor used since its turn started */
  spent: readonly ActionCost[];
}

/** On the own turn the action and the Bonus Action come first, outside it the Reaction; what is used up waits */
export const groupOf = (cost: ActionCost, { own, spent }: FieldTurn): FieldGroup => ((cost === 'reaction') === !own && !spent.includes(cost) ? 'now' : 'later');

/** What the now group can use at the moment, for its heading */
export const freeCosts = (turn: FieldTurn): ActionCost[] => (['action', 'bonus', 'reaction'] as const).filter((cost) => groupOf(cost, turn) === 'now');

export type SecondAttack = 'waits' | 'open' | 'used';

/**
 * The extra attack of the Light property: it follows an attack with another
 * Light weapon in the same turn and counts once. `light`: names of the attacks
 * that open it (`opensSecond`); `second`: names of all extra attacks. An attack with
 * a feature's extra dice carries them behind its name.
 */
export function secondAttack(rolled: readonly Pick<AttackRecord, 'name' | 'withdrawn'>[], light: readonly string[], second: readonly string[]): SecondAttack {
  const made = (names: readonly string[]) => rolled.some((record) => !record.withdrawn && names.some((name) => record.name === name || record.name.startsWith(`${name} (`)));
  return made(second) ? 'used' : made(light) ? 'open' : 'waits';
}

/** The group of the extra attack. With Nick (no cost of its own) it belongs to the Attack action and stands beside it from the start */
export function secondGroup(standing: SecondAttack, cost: 'bonus' | undefined, turn: FieldTurn): FieldGroup {
  if (!turn.own || standing === 'used') return 'later';
  if (cost === 'bonus') return standing === 'open' ? groupOf('bonus', turn) : 'later';
  return standing === 'open' ? 'now' : groupOf('action', turn);
}

export interface SpellRank {
  /** Castable without a slot, although it has a level */
  free: boolean;
  /** How often the character cast it in this fight */
  casts: number;
  level: number;
}

/** Free spells first, then the ones cast most in this fight, then by level; equal ones keep their order */
export const bySpellRank = (a: SpellRank, b: SpellRank): number => Number(b.free) - Number(a.free) || b.casts - a.casts || a.level - b.level;
