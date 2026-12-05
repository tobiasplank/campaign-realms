/**
 * Hit points: the maximum of the first class's hit die plus the
 * Constitution modifier at character level 1; for each further level the
 * fixed value (half the die plus one) or a roll of that level's class die,
 * plus the Constitution modifier, at least 1 per level.
 *
 * Multiclass characters (phase 14): the levels after the first are ordered
 * as the first class's levels 2 and up, then each further class in the
 * order taken. `build.hitPoints.rolls[i]` belongs to the i-th of them.
 */
import type { CharacterBuild, Issue } from './types.ts';
import type { ResolvedBuild } from './choices.ts';

export const averageHitDie = (hitDie: number): number => hitDie / 2 + 1;

/** Hit die of every character level after the first, in roll order */
export function laterLevelDice(resolved: ResolvedBuild): number[] {
  const dice: number[] = [];
  for (const cls of resolved.classes) {
    const count = cls.initial ? cls.level - 1 : cls.level;
    for (let index = 0; index < count; index++) dice.push(cls.entry.data.hitDie);
  }
  return dice;
}

/** Hit Dice per die type, largest die first */
export function hitDicePool(resolved: ResolvedBuild): { die: number; count: number }[] {
  const pool = new Map<number, number>();
  for (const cls of resolved.classes) pool.set(cls.entry.data.hitDie, (pool.get(cls.entry.data.hitDie) ?? 0) + cls.level);
  return [...pool].map(([die, count]) => ({ die, count })).sort((a, b) => b.die - a.die);
}

export function maxHitPoints(resolved: ResolvedBuild, conModifier: number): number {
  const hitDie = resolved.classEntry?.data.hitDie;
  if (!hitDie) return 0;
  const { level, hitPoints } = resolved.build;
  let total = Math.max(1, hitDie + conModifier);
  laterLevelDice(resolved).forEach((die, index) => {
    const roll = hitPoints.method === 'rolled' ? hitPoints.rolls[index] : undefined;
    const value = roll !== undefined && Number.isInteger(roll) && roll >= 1 && roll <= die ? roll : averageHitDie(die);
    total += Math.max(1, value + conModifier);
  });
  for (const { grant } of resolved.grants) if (grant.type === 'hit-points') total += grant.perLevel * level;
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
