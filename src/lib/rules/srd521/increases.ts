/**
 * The ability increases of a background as one choice: +2 and +1 to two of
 * its abilities or +1 to all three, never above 20 (SRD 5.2.1). Shared by
 * the character wizard, the sheet and the takeover.
 */
import { ABILITIES, type Ability } from '../../srd/vocabulary.ts';
import { ABILITY_MAXIMUM, validateBackgroundBonus } from './abilities.ts';
import type { AbilityScores, CharacterBuild, Issue } from './types.ts';

export type Increases = CharacterBuild['backgroundBonus'];

/** Whether a score can still take the points */
export const canIncrease = (base: AbilityScores | null, ability: Ability, points: number): boolean => (base?.[ability] ?? 0) + points <= ABILITY_MAXIMUM;

/** A complete choice the rules allow */
export function isIncreaseChoice(increases: Increases, allowed: readonly Ability[], base: AbilityScores | null): boolean {
  const issues: Issue[] = [];
  validateBackgroundBonus(increases, allowed, base, issues);
  return issues.length === 0;
}

/** The part of the stored increases that still fits: what a new choice starts from */
export function fittingIncreases(increases: Increases, allowed: readonly Ability[], base: AbilityScores | null): Increases {
  return Object.fromEntries(ABILITIES.flatMap((ability) => {
    const points = increases[ability] ?? 0;
    return points > 0 && allowed.includes(ability) && canIncrease(base, ability, points) ? [[ability, points]] : [];
  }));
}
