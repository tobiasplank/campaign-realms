/**
 * Hit points: the maximum of the first class's hit die plus the
 * Constitution modifier at character level 1; for each further level the
 * fixed value (half the die plus one) or a roll of that level's class die,
 * plus the Constitution modifier, at least 1 per level.
 *
 * Multiclass characters (phase 14): the levels after the first follow
 * `build.levelOrder` (the order they were gained, set by the level-up
 * wizard); without it, the first class's levels 2 and up, then each further
 * class in the order taken. `build.hitPoints.rolls[i]` belongs to the i-th
 * of them.
 */
import type { CharacterBuild, Issue } from './types.ts';
import type { ResolvedBuild } from './choices.ts';
import { levelOrderOf } from './levelOrder.ts';
import { amountOf, type AmountContext } from './grantEffects.ts';

export const averageHitDie = (hitDie: number): number => hitDie / 2 + 1;

/** Hit die of every character level after the first, in roll order */
export function laterLevelDice(resolved: ResolvedBuild): number[] {
  const dice = new Map(resolved.classes.map((cls) => [cls.ref, cls.entry.data.hitDie]));
  const order = levelOrderOf(resolved.build);
  // Levels of classes that can't be resolved are left out; validation reports them
  if (order.every((ref) => dice.has(ref))) return order.map((ref) => dice.get(ref) as number);
  const result: number[] = [];
  for (const cls of resolved.classes) {
    const count = cls.initial ? cls.level - 1 : cls.level;
    for (let index = 0; index < count; index++) result.push(cls.entry.data.hitDie);
  }
  return result;
}

/** Hit Dice per die type, largest die first */
export function hitDicePool(resolved: ResolvedBuild): { die: number; count: number }[] {
  const pool = new Map<number, number>();
  for (const cls of resolved.classes) pool.set(cls.entry.data.hitDie, (pool.get(cls.entry.data.hitDie) ?? 0) + cls.level);
  return [...pool].map(([die, count]) => ({ die, count })).sort((a, b) => b.die - a.die);
}

/** Hit points a level after the first adds: the roll or the die's average, plus the Constitution modifier, at least 1 */
export function levelHitPoints(die: number, roll: number | 'fixed', conModifier: number): number {
  return Math.max(1, (roll === 'fixed' ? averageHitDie(die) : roll) + conModifier);
}

/** `context`: what homebrew hit point amounts depend on (grantEffects.ts) */
export function maxHitPoints(resolved: ResolvedBuild, conModifier: number, context: AmountContext): number {
  const hitDie = resolved.classEntry?.data.hitDie;
  if (!hitDie) return 0;
  const { level, hitPoints } = resolved.build;
  let total = Math.max(1, hitDie + conModifier);
  laterLevelDice(resolved).forEach((die, index) => {
    const roll = hitPoints.method === 'rolled' ? hitPoints.rolls[index] : undefined;
    const value = roll !== undefined && Number.isInteger(roll) && roll >= 1 && roll <= die ? roll : averageHitDie(die);
    total += levelHitPoints(die, value, conModifier);
  });
  for (const { grant } of resolved.grants) {
    if (grant.type !== 'hit-points') continue;
    total += grant.perLevel !== undefined ? grant.perLevel * level : grant.amount !== undefined ? amountOf(grant.amount, context) : 0;
  }
  return total;
}

/** `dice`: the hit die of each level after the first (`laterLevelDice`) */
export function validateHitPoints(build: CharacterBuild, dice: readonly number[], issues: Issue[]): void {
  if (build.hitPoints.method !== 'rolled' || dice.length === 0) return;
  const path = 'hitPoints.rolls';
  const { rolls } = build.hitPoints;
  if (rolls.length < dice.length) {
    issues.push({ severity: 'incomplete', code: 'hit-points.rolls-missing', path, params: { count: dice.length } });
  } else if (rolls.length > dice.length) {
    issues.push({ severity: 'error', code: 'hit-points.too-many-rolls', path, params: { count: dice.length } });
  }
  rolls.forEach((roll, index) => {
    const die = dice[index];
    if (die === undefined) return;
    if (!Number.isInteger(roll) || roll < 1 || roll > die) {
      issues.push({ severity: 'error', code: 'hit-points.roll-invalid', path: `${path}.${index}`, params: { die } });
    }
  });
}
