/**
 * Hit points: the maximum of the hit die plus the Constitution modifier at
 * level 1; for each further level the fixed value (half the die plus one) or
 * a roll, plus the Constitution modifier, at least 1 per level.
 */
import type { CharacterBuild, Issue } from './types.ts';
import type { ResolvedBuild } from './choices.ts';

export const averageHitDie = (hitDie: number): number => hitDie / 2 + 1;

export function maxHitPoints(resolved: ResolvedBuild, conModifier: number): number {
  const hitDie = resolved.classEntry?.data.hitDie;
  if (!hitDie) return 0;
  const { level, hitPoints } = resolved.build;
  let total = Math.max(1, hitDie + conModifier);
  for (let index = 0; index < level - 1; index++) {
    const roll = hitPoints.method === 'rolled' ? hitPoints.rolls[index] : undefined;
    const value = roll !== undefined && Number.isInteger(roll) && roll >= 1 && roll <= hitDie ? roll : averageHitDie(hitDie);
    total += Math.max(1, value + conModifier);
  }
  for (const { grant } of resolved.grants) if (grant.type === 'hit-points') total += grant.perLevel * level;
  return total;
}

export function validateHitPoints(build: CharacterBuild, hitDie: number | null, issues: Issue[]): void {
  if (build.hitPoints.method !== 'rolled' || !hitDie) return;
  const path = 'hitPoints.rolls';
  const { rolls } = build.hitPoints;
  if (rolls.length < build.level - 1) {
    issues.push({ severity: 'incomplete', code: 'hit-points.rolls-missing', path, params: { count: build.level - 1 } });
  } else if (rolls.length > build.level - 1) {
    issues.push({ severity: 'error', code: 'hit-points.too-many-rolls', path, params: { count: build.level - 1 } });
  }
  rolls.forEach((roll, index) => {
    if (!Number.isInteger(roll) || roll < 1 || roll > hitDie) {
      issues.push({ severity: 'error', code: 'hit-points.roll-invalid', path: `${path}.${index}`, params: { die: hitDie } });
    }
  });
}
