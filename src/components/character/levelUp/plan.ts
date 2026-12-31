/**
 * What the level-up wizard edits (plan 20261206_plan_level_up.md, section 5):
 * how many levels, the decisions for each and the builds they lead to. The
 * plan stays in this tab until the level up is saved.
 */
import { arr, int, obj, parseWire, record, str, type Parser } from '../../../lib/api/wire';
import type { CharacterRecord } from '../../../lib/characters/wire';
import type { TableChoices } from '../../../lib/rules/srd521/restChoices';
import { applyLevelUp, changesBetween, levelUpSwapSlots, type LevelUpChanges, type LevelUpHitPoints, type LevelUpPlan, type LevelUpSwap, type LevelUpSwapSlot } from '../../../lib/rules/srd521/advancement';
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

/** `table`: choices that count at the table instead of the sheet's; a plan made on others is no longer right */
export const storageKey = (character: CharacterRecord, revision: number, table: TableChoices['restChoices']) => `realm-level-plan:${character.id}:${revision}${table ? `:${JSON.stringify(Object.entries(table).sort())}` : ''}`;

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

/** The slots a new level allows a replacement in */
export const swapSlotsOf = (info: LevelInfo, plan: LevelUpPlan): LevelUpSwapSlot[] => levelUpSwapSlots(info.resolvedBefore, info.resolvedAfter, plan.classes[info.index]);

/** True when a pick shall go and nothing takes its place yet, in a slot the step shows */
export const swapIncomplete = (levels: readonly LevelInfo[], plan: LevelUpPlan): boolean =>
  levels.some((info) => {
    const waiting = (plan.swaps ?? []).filter((swap) => swap.level === info.index && !swap.add);
    return waiting.length > 0 && swapSlotsOf(info, plan).some(({ slot }) => waiting.some((swap) => swap.slot === slot.id));
  });

/** The replacement another slot of the same group already takes at this level: there is only one for all of them */
export const sharedSwap = (plan: LevelUpPlan, slots: readonly LevelUpSwapSlot[], level: number, slot: string): LevelUpSwap | null => {
  const group = slots.find((entry) => entry.slot.id === slot)?.group;
  return plan.swaps?.find((swap) => swap.level === level && swap.slot !== slot && slots.some((entry) => entry.slot.id === swap.slot && entry.group === group)) ?? null;
};

/**
 * The plan with the replacement of one slot at one level set, or taken back
 * (`next` null). The replacements of other slots stay as they are, so a slot
 * whose group has used its one replacement elsewhere takes none. A later
 * level that replaces what this one brings goes on from the new pick.
 */
export function withSwap(plan: LevelUpPlan, slots: readonly LevelUpSwapSlot[], level: number, slot: string, next: Omit<LevelUpSwap, 'level' | 'slot'> | null): LevelUpPlan {
  if (next && sharedSwap(plan, slots, level, slot)) return plan;
  const all = plan.swaps ?? [];
  const previous = all.find((swap) => swap.level === level && swap.slot === slot);
  const before = previous ? previous.add || previous.remove : next?.remove;
  const after = next ? next.add || next.remove : previous?.remove;
  const later = all.filter((swap) => swap.slot === slot && swap.level > level && swap.remove === before).sort((a, b) => a.level - b.level)[0];
  const swaps = all.flatMap((swap) => {
    if (swap === previous) return [];
    if (swap !== later || after === undefined) return [swap];
    return after === swap.add ? [] : [{ ...swap, remove: after }];
  });
  return { ...plan, swaps: next ? [...swaps, { level, slot, ...next }] : swaps };
}
