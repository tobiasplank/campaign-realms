/**
 * What the level-up wizard edits (plan 20261206_plan_level_up.md, section 5):
 * how many levels, the decisions for each and the builds they lead to. The
 * plan stays in this tab until the level up is saved.
 */
import { arr, int, obj, parseWire, record, str, type Parser } from '../../../lib/api/wire';
import type { CharacterRecord } from '../../../lib/characters/wire';
import { applyLevelUp, changesBetween, type LevelUpChanges, type LevelUpHitPoints, type LevelUpPlan } from '../../../lib/rules/srd521/advancement';
import { resolveBuild, type ResolvedBuild } from '../../../lib/rules/srd521/choices';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import type { CharacterBuild } from '../../../lib/rules/srd521/types';

export interface LevelUpData {
  count: number;
  plan: LevelUpPlan;
}

/** One new level: the builds before and after it and what it brings */
export interface LevelInfo {
  level: number;
  index: number;
  before: CharacterBuild;
  after: CharacterBuild;
  resolvedBefore: ResolvedBuild;
  resolvedAfter: ResolvedBuild;
  changes: LevelUpChanges;
}

export const storageKey = (character: CharacterRecord, revision: number) => `realm-level-plan:${character.id}:${revision}`;

const hitPointChoice: Parser<LevelUpHitPoints> = (value, path) => (value === null || value === 'fixed' ? value : int(value, path));

/** The plan stored for this tab; a stale or edited one reads as none */
const parseStoredData = obj({
  count: int,
  plan: obj(
    { classes: arr(str), hitPoints: arr(hitPointChoice), choices: record(arr(str)) },
    { swaps: arr(obj({ level: int, slot: str, remove: str, add: str })) },
  ),
});

export function loadStoredData(key: string): LevelUpData | null {
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    return parseWire(parseStoredData, value);
  } catch {
    return null;
  }
}

/** Fills the plan up to `count` levels: new levels go to the class of the level before */
export function fitPlan(plan: LevelUpPlan, count: number, base: CharacterBuild): LevelUpPlan {
  const classes = plan.classes.slice(0, count);
  const hitPoints = plan.hitPoints.slice(0, count);
  while (classes.length < count) {
    classes.push(classes[classes.length - 1] ?? base.levelOrder?.[base.levelOrder.length - 1] ?? (base.class as string));
    hitPoints.push(null);
  }
  const swaps = plan.swaps?.filter((swap) => swap.level < count);
  return { ...plan, classes, hitPoints, ...(swaps ? { swaps } : {}) };
}

/** The build after each new level, with the picks the plan has so far */
export function levelsOf(base: CharacterBuild, { count, plan }: LevelUpData, content: RulesContent): LevelInfo[] {
  const result: LevelInfo[] = [];
  let before = base;
  let resolvedBefore = resolveBuild(base, content);
  for (let index = 0; index < count; index++) {
    const after = applyLevelUp(base, plan, index + 1, content);
    if (after.level !== base.level + index + 1) break;
    const resolvedAfter = resolveBuild(after, content);
    result.push({ level: after.level, index, before, after, resolvedBefore, resolvedAfter, changes: changesBetween(resolvedBefore, resolvedAfter, content) });
    before = after;
    resolvedBefore = resolvedAfter;
  }
  return result;
}
