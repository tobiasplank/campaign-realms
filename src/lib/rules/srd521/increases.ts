/**
 * The ability increases of a background as one choice: +2 and +1 to two of
 * its abilities or +1 to all three, never above 20 (SRD 5.2.1). Shared by
 * the character wizard, the sheet and the takeover.
 */
import { ABILITIES, type Ability } from '../../srd/vocabulary.ts';
import { ABILITY_MAXIMUM, resolvedAbilityScores, validateAbilityIncreases, validateBackgroundBonus } from './abilities.ts';
import type { ResolvedBuild } from './choices.ts';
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

/** How many points the background can add to each score */
export type IncreaseRoom = Readonly<Record<Ability, number>>;

/**
 * Room for increases on this sheet. Later levels count too: a score they
 * bring to 20 has no room below them, a point would be lost.
 */
export function increaseRoom(resolved: ResolvedBuild): IncreaseRoom {
  const base = resolved.build.abilities?.base ?? null;
  const scoreWith = (ability: Ability, points: number) => resolvedAbilityScores({ ...resolved, build: { ...resolved.build, backgroundBonus: { [ability]: points } } })[ability];
  const fits = (ability: Ability, points: number) => canIncrease(base, ability, points) && (!base || scoreWith(ability, points) - scoreWith(ability, 0) === points);
  return Object.fromEntries(ABILITIES.map((ability) => [ability, fits(ability, 2) ? 2 : fits(ability, 1) ? 1 : 0])) as Record<Ability, number>;
}

/**
 * Whether increases of the background would leave the sheet with a fault it
 * must not get from them: they don't fit the background it has then, or a
 * later increase would go over the limit that didn't before.
 */
export function increasesMisfit(before: ResolvedBuild, after: ResolvedBuild, issues: readonly Issue[]): boolean {
  if (issues.some(({ path, severity }) => path === 'backgroundBonus' && severity !== 'warning')) return true;
  const over = (resolved: ResolvedBuild) => {
    const found: Issue[] = [];
    validateAbilityIncreases(resolved, found);
    return found.length;
  };
  return over(after) > over(before);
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

export function increaseRepair(stored: Increases, allowed: readonly Ability[], base: AbilityScores | null, room: IncreaseRoom): IncreaseRepair {
  const all = increasesOf(stored);
  const fits = ({ ability, points }: Increase) => allowed.includes(ability) && canIncrease(base, ability, points);
  const misfits = all.filter((increase) => !fits(increase));
  const kept = Object.fromEntries(all.filter(fits).map(({ ability, points }) => [ability, points]));
  const shape = all.map(({ points }) => points).join();
  const open = misfits.map(({ points }) => points);
  const whole = (shape !== '2,1' && shape !== '1,1,1') || !canFill(open, kept, allowed, room);
  return whole ? { misfits, kept: {}, open: [], whole } : { misfits, kept, open, whole };
}

/** Whether every open increase finds an ability of its own */
function canFill(open: readonly number[], taken: Increases, allowed: readonly Ability[], room: IncreaseRoom): boolean {
  const [points, ...rest] = open;
  if (points === undefined) return true;
  return increaseOptions(points, taken, allowed, room).some((ability) => canFill(rest, { ...taken, [ability]: points }, allowed, room));
}

/** Abilities an open increase can go to, beside those that rise already */
export const increaseOptions = (points: number, taken: Increases, allowed: readonly Ability[], room: IncreaseRoom): Ability[] =>
  allowed.filter((ability) => !taken[ability] && room[ability] >= points);

/** Three abilities rising by 1 leave nothing to choose: whoever is left gets it */
export function onlyWay(open: readonly number[], kept: Increases, allowed: readonly Ability[], room: IncreaseRoom): Ability[] | null {
  if (open.length === 0 || open.some((points) => points !== open[0])) return null;
  const options = increaseOptions(open[0], kept, allowed, room);
  return options.length === open.length ? options : null;
}

export interface IncreaseShapes {
  /** Two abilities rise, by 2 and by 1 */
  split: boolean;
  /** Three abilities rise by 1 */
  even: boolean;
}

/** What is possible when the whole choice is made anew; neither while no score has room */
export const increaseShapes = (allowed: readonly Ability[], room: IncreaseRoom): IncreaseShapes => ({ split: canFill([2, 1], {}, allowed, room), even: canFill([1, 1, 1], {}, allowed, room) });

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
export function increasesFrom(repair: IncreaseRepair, picks: IncreasePicks, allowed: readonly Ability[], base: AbilityScores | null, room: IncreaseRoom): Increases | null {
  const open = openIncreases(repair, picks.even);
  const chosen = onlyWay(open, repair.kept, allowed, room) ?? open.map((_, index) => picks.abilities[index] ?? null);
  const result: Increases = { ...repair.kept };
  for (const [index, ability] of chosen.entries()) {
    if (ability === null || room[ability] < open[index]) return null;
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
