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

export interface Increase {
  ability: Ability;
  points: number;
}

/** What is wrong about the stored increases and what has to be asked to put it right */
export interface IncreaseRepair {
  /** Increases on the sheet that don't fit; empty when only the distribution is wrong or missing */
  misfits: Increase[];
  /** Increases that fit and stay */
  kept: Increases;
  /** Points looking for an ability, the larger first; empty when `whole` */
  open: number[];
  /** The whole choice is made anew, with the question whether two or three abilities rise */
  whole: boolean;
}

const increasesOf = (increases: Increases): Increase[] =>
  ABILITIES.flatMap((ability) => (increases[ability] ? [{ ability, points: increases[ability] ?? 0 }] : [])).sort((a, b) => b.points - a.points);

export function increaseRepair(stored: Increases, allowed: readonly Ability[], base: AbilityScores | null): IncreaseRepair {
  const all = increasesOf(stored);
  const fits = ({ ability, points }: Increase) => allowed.includes(ability) && canIncrease(base, ability, points);
  const misfits = all.filter((increase) => !fits(increase));
  const kept = Object.fromEntries(all.filter(fits).map(({ ability, points }) => [ability, points]));
  const shape = all.map(({ points }) => points).join();
  const open = misfits.map(({ points }) => points);
  const whole = (shape !== '2,1' && shape !== '1,1,1') || !canFill(open, kept, allowed, base);
  return whole ? { misfits, kept: {}, open: [], whole } : { misfits, kept, open, whole };
}

/** Whether every open increase finds an ability of its own */
function canFill(open: readonly number[], taken: Increases, allowed: readonly Ability[], base: AbilityScores | null): boolean {
  const [points, ...rest] = open;
  if (points === undefined) return true;
  return allowed.some((ability) => !taken[ability] && canIncrease(base, ability, points) && canFill(rest, { ...taken, [ability]: points }, allowed, base));
}

/** Abilities an open increase can go to, beside those that rise already */
export const increaseOptions = (points: number, taken: Increases, allowed: readonly Ability[], base: AbilityScores | null): Ability[] =>
  allowed.filter((ability) => !taken[ability] && canIncrease(base, ability, points));

/** Three abilities rising by 1 leave nothing to choose: whoever is left gets it */
export function onlyWay(open: readonly number[], kept: Increases, allowed: readonly Ability[], base: AbilityScores | null): Ability[] | null {
  if (open.length === 0 || open.some((points) => points !== open[0])) return null;
  const options = increaseOptions(open[0], kept, allowed, base);
  return options.length === open.length ? options : null;
}

/** What the member picked so far; `even` counts only when the whole choice is made anew */
export interface IncreasePicks {
  /** Three abilities rise by 1 instead of two by 2 and 1 */
  even: boolean;
  /** One per open increase, in the order of `openIncreases` */
  abilities: readonly (Ability | null)[];
}

export const NO_PICKS: IncreasePicks = { even: false, abilities: [] };

/** Points to be given out, each to an ability of its own */
export const openIncreases = (repair: IncreaseRepair, even: boolean): number[] => (repair.whole ? (even ? [1, 1, 1] : [2, 1]) : repair.open);

/** The increases the picks lead to; null while one is missing */
export function increasesFrom(repair: IncreaseRepair, picks: IncreasePicks, allowed: readonly Ability[], base: AbilityScores | null): Increases | null {
  const open = openIncreases(repair, picks.even);
  const chosen = onlyWay(open, repair.kept, allowed, base) ?? open.map((_, index) => picks.abilities[index] ?? null);
  const result: Increases = { ...repair.kept };
  for (const [index, ability] of chosen.entries()) {
    if (ability === null) return null;
    result[ability] = open[index];
  }
  return isIncreaseChoice(result, allowed, base) ? result : null;
}

/** The picks behind a stored proposal, so its page opens with them */
export function picksFrom(repair: IncreaseRepair, increases: Increases): IncreasePicks {
  const chosen = increasesOf(increases).filter(({ ability }) => !repair.kept[ability]);
  const even = repair.whole && chosen.length === 3;
  const open = openIncreases(repair, even);
  const fits = chosen.length === open.length && chosen.every(({ points }, index) => points === open[index]);
  return fits ? { even, abilities: chosen.map(({ ability }) => ability) } : { ...NO_PICKS, even };
}
