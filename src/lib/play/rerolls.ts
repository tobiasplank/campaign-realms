/**
 * Homebrew re-rolls in play (plan
 * documentation/20261215_plan_homebrew_mechanics_and_reserve.md, M9): which
 * re-roll traits a character may use on a d20 right now, which die counts
 * by the trait's rule, and spending the use in the play state. Shared by
 * the encounter's result cards and the sheet's roll results.
 */
import type { TraitReroll } from '../rules/srd521/grantEffects';
import type { RerollRoll } from '../srd/schema';
import type { RollKind } from './rollLog';
import { setSpentUses, spentUses, type CharacterPlayState, type PlayLimits } from './state';

export interface RerollChoice {
  trait: TraitReroll;
  /** Uses left before this re-roll */
  left: number;
}

/**
 * Traits that fit the roll: `own` traits for the character's own roll of
 * that kind, `against` traits for an attack roll against the character.
 * Traits whose use is spent (or no longer on the sheet) are left out.
 */
export function rerollChoices(traits: readonly TraitReroll[], state: CharacterPlayState, limits: PlayLimits, roll: RerollRoll, whose: 'own' | 'against'): RerollChoice[] {
  const choices: RerollChoice[] = [];
  for (const trait of traits) {
    if (trait.whose !== whose || !trait.rolls.includes(roll)) continue;
    const use = limits.uses.find((entry) => entry.key === trait.use);
    if (!use) continue;
    const left = use.max - spentUses(state, use.key);
    if (left > 0) choices.push({ trait, left });
  }
  return choices;
}

/**
 * Which d20 counts after the re-roll. `better` means higher for the own roll
 * and lower for an attack against the character; `choose` takes the
 * roller's pick (`picked`), and without one the new die.
 */
export function keptDie(keep: TraitReroll['keep'], whose: 'own' | 'against', old: number, fresh: number, picked?: 'new' | 'old'): 'new' | 'old' {
  if (keep === 'new') return 'new';
  if (keep === 'choose') return picked ?? 'new';
  const better = whose === 'own' ? fresh >= old : fresh <= old;
  return better ? 'new' : 'old';
}

/** Spends one use of the trait; null when none is left */
export function spendReroll(state: CharacterPlayState, limits: PlayLimits, trait: TraitReroll): CharacterPlayState | null {
  const use = limits.uses.find((entry) => entry.key === trait.use);
  const spent = spentUses(state, trait.use);
  if (!use || spent >= use.max) return null;
  return setSpentUses(state, limits, trait.use, spent + 1);
}

/** The re-roll kind of a sheet roll: death saves are booked at once and never re-rolled */
export function rerollRollOf(kind: RollKind): RerollRoll | null {
  if (kind === 'attack' || kind === 'spell-attack') return 'attack';
  if (kind === 'save') return 'save';
  if (kind === 'check' || kind === 'skill' || kind === 'initiative') return 'check';
  return null;
}
