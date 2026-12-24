/**
 * Ability scores: generation methods, background increases and modifiers
 * (SRD 5.2.1, "Generate Your Ability Scores" and "Adjust Ability Scores").
 */
import type { Grant, SpeciesData } from '../../srd/schema.ts';
import { ABILITIES, type Ability } from '../../srd/vocabulary.ts';
import type { ResolvedBuild } from './choices.ts';
import type { AbilityScores, CharacterBuild, Issue } from './types.ts';

export const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8] as const;

export const POINT_BUY_BUDGET = 27;
/** Point cost per score; point buy allows 8 to 15 */
export const POINT_BUY_COST: Readonly<Record<number, number>> = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 };

/** Scores can't exceed 20 through background increases */
export const ABILITY_MAXIMUM = 20;
/** Hard bounds of any score (game rules allow 1 to 30) */
export const SCORE_MIN = 1;
export const SCORE_MAX = 30;

export const abilityModifier = (score: number): number => Math.floor((score - 10) / 2);

/** Points spent for point buy scores; null if a score is outside 8 to 15 */
export function pointBuyCost(scores: AbilityScores): number | null {
  let total = 0;
  for (const ability of ABILITIES) {
    const cost = POINT_BUY_COST[scores[ability]];
    if (cost === undefined) return null;
    total += cost;
  }
  return total;
}

/**
 * The method that explains given base scores: the standard array, a point
 * buy within the budget, or else manual entry (assistant drafts, plan
 * 20261215_plan_claude_mcp_server.md). Rolled scores need their dice and are
 * never guessed.
 */
export function abilityMethodFor(scores: AbilityScores): 'standard-array' | 'point-buy' | 'manual' {
  const values = ABILITIES.map((ability) => scores[ability]);
  if (isPermutation(values, STANDARD_ARRAY)) return 'standard-array';
  const cost = pointBuyCost(scores);
  return cost !== null && cost <= POINT_BUY_BUDGET ? 'point-buy' : 'manual';
}

const isDie = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 6;

/** Total of four d6 without the lowest die; null for anything but four d6 */
export function rolledScore(dice: readonly number[]): number | null {
  if (dice.length !== 4 || !dice.every(isDie)) return null;
  return dice.reduce((sum, die) => sum + die, 0) - Math.min(...dice);
}

/** True if `values` is a permutation of `pool` */
function isPermutation(values: readonly number[], pool: readonly number[]): boolean {
  if (values.length !== pool.length) return false;
  const a = [...values].sort((x, y) => x - y);
  const b = [...pool].sort((x, y) => x - y);
  return a.every((value, index) => value === b[index]);
}

export function validateAbilityScores(abilities: CharacterBuild['abilities'], issues: Issue[]): void {
  const path = 'abilities';
  if (!abilities) {
    issues.push({ severity: 'incomplete', code: 'abilities.missing', path });
    return;
  }
  const values = ABILITIES.map((ability) => abilities.base[ability]);
  switch (abilities.method) {
    case 'standard-array':
      if (!isPermutation(values, STANDARD_ARRAY)) issues.push({ severity: 'error', code: 'abilities.not-standard-array', path });
      break;
    case 'point-buy': {
      const cost = pointBuyCost(abilities.base);
      if (cost === null) issues.push({ severity: 'error', code: 'abilities.point-buy-range', path, params: { min: 8, max: 15 } });
      else if (cost > POINT_BUY_BUDGET) {
        issues.push({ severity: 'error', code: 'abilities.point-buy-over-budget', path, params: { cost, budget: POINT_BUY_BUDGET } });
      } else if (cost < POINT_BUY_BUDGET) {
        issues.push({ severity: 'warning', code: 'abilities.point-buy-unspent', path, params: { cost, budget: POINT_BUY_BUDGET } });
      }
      break;
    }
    case 'manual':
      issues.push({ severity: 'warning', code: 'abilities.manual', path });
      break;
    case 'rolled': {
      const rolls = abilities.rolls ?? [];
      const totals = rolls.map(rolledScore);
      if (rolls.length !== 6 || totals.some((total) => total === null)) {
        issues.push({ severity: 'error', code: 'abilities.rolls-invalid', path: 'abilities.rolls' });
      } else if (!isPermutation(values, totals as number[])) {
        issues.push({ severity: 'error', code: 'abilities.rolls-mismatch', path });
      }
      break;
    }
  }
}

/**
 * Background increases: +2 and +1 to two different listed abilities, or +1 to
 * all three listed abilities. Scores can't exceed 20.
 */
export function validateBackgroundBonus(
  bonus: CharacterBuild['backgroundBonus'],
  allowed: readonly Ability[],
  base: AbilityScores | null,
  issues: Issue[],
): void {
  const path = 'backgroundBonus';
  const entries = Object.entries(bonus).filter(([, value]) => value !== 0) as [Ability, number][];
  if (entries.length === 0) {
    issues.push({ severity: 'incomplete', code: 'background-bonus.missing', path });
    return;
  }
  for (const [ability] of entries) {
    if (!allowed.includes(ability)) issues.push({ severity: 'error', code: 'background-bonus.ability-not-allowed', path, params: { ability } });
  }
  const values = entries.map(([, value]) => value).sort((a, b) => b - a);
  const valid = (values.length === 2 && values[0] === 2 && values[1] === 1) || (values.length === 3 && values.every((v) => v === 1));
  if (!valid) issues.push({ severity: 'error', code: 'background-bonus.invalid-distribution', path });
  if (base) {
    for (const [ability, value] of entries) {
      if (base[ability] + value > ABILITY_MAXIMUM) {
        issues.push({ severity: 'error', code: 'abilities.above-maximum', path, params: { ability, max: ABILITY_MAXIMUM } });
      }
    }
  }
}

const isAbility = (value: string): value is Ability => (ABILITIES as readonly string[]).includes(value);

/** The species raises ability scores itself: a fixed bonus in a trait or option, or its mark */
export function speciesRaisesAbilities(species: SpeciesData): boolean {
  if (species.ownAbilityIncreases) return true;
  const raises = (grants: readonly Grant[] | undefined): boolean =>
    (grants ?? []).some((grant) => grant.type === 'ability-bonus' || (grant.type === 'choice' && (grant.options ?? []).some((option) => raises(option.grants))));
  return species.traits.some((trait) => raises(trait.grants)) || Object.values(species.options ?? {}).some((options) => options.some((option) => raises(option.grants)));
}

/**
 * Where the increases at level 1 come from (plan
 * 20261222_plan_assistant_reading_and_book_content.md, D3): the background
 * (SRD 5.2.1), a species that brings its own, or nowhere because the scores
 * were typed in as final values.
 */
export function startingIncreases(resolved: Pick<ResolvedBuild, 'build' | 'species'>): 'background' | 'species' | 'final' {
  if (resolved.build.abilities?.final) return 'final';
  return resolved.species && speciesRaisesAbilities(resolved.species.data) ? 'species' : 'background';
}

/** Scores before any choice of ability points: base, background increase and fixed bonuses */
export function startingAbilityScores(resolved: ResolvedBuild): AbilityScores {
  const scores = finalAbilityScores(startingIncreases(resolved) === 'background' ? resolved.build : { ...resolved.build, backgroundBonus: {} });
  for (const { grant } of resolved.grants) {
    if (grant.type !== 'ability-bonus') continue;
    for (const ability of ABILITIES) {
      const points = grant.abilities[ability];
      // A score already above the limit stays
      if (points) scores[ability] = Math.max(scores[ability], Math.min(grant.maximum ?? ABILITY_MAXIMUM, scores[ability] + points));
    }
  }
  return scores;
}

/**
 * Final scores of a resolved build: the starting scores, then the
 * ability points of feats (Ability Score Improvement, Epic Boons), each up to
 * the limit of its feat.
 */
export function resolvedAbilityScores(resolved: ResolvedBuild): AbilityScores {
  return abilityScoresBefore(resolved, null);
}

/**
 * Scores before an ability-increase slot: the starting scores and the
 * ability points of the slots before it (in the order the rules apply them).
 */
export function abilityScoresBefore(resolved: ResolvedBuild, slotId: string | null): AbilityScores {
  const scores = startingAbilityScores(resolved);
  for (const slot of resolved.slots) {
    if (slot.id === slotId) break;
    if (slot.kind !== 'ability-increase') continue;
    for (const ability of resolved.picks.get(slot.id) ?? []) {
      // A score already above the limit (typed in, a species' own maximum) stays
      if (isAbility(ability)) scores[ability] = Math.max(scores[ability], Math.min(slot.maximum ?? SCORE_MAX, scores[ability] + 1));
    }
  }
  return scores;
}

/** Ability points that would raise a score above the limit of their feat */
export function validateAbilityIncreases(resolved: ResolvedBuild, issues: Issue[]): void {
  const scores = startingAbilityScores(resolved);
  for (const slot of resolved.slots) {
    if (slot.kind !== 'ability-increase') continue;
    const max = slot.maximum ?? SCORE_MAX;
    for (const ability of resolved.picks.get(slot.id) ?? []) {
      if (!isAbility(ability)) continue;
      if (scores[ability] + 1 > max) {
        issues.push({ severity: 'error', code: 'abilities.above-maximum', path: slot.id, params: { ability, max } });
      }
      scores[ability] = Math.max(scores[ability], Math.min(max, scores[ability] + 1));
    }
  }
}

/** Base plus background increase alone (see startingAbilityScores and resolvedAbilityScores) */
export function finalAbilityScores(build: CharacterBuild): AbilityScores {
  const scores = {} as AbilityScores;
  for (const ability of ABILITIES) {
    const base = build.abilities?.base[ability] ?? 10;
    scores[ability] = base + (build.backgroundBonus[ability] ?? 0);
  }
  return scores;
}
