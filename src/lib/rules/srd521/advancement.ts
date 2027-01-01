/**
 * Level advancement after SRD 5.2.1 ("Character Creation" > "Level
 * Advancement"): Experience Point thresholds, the level a character has
 * earned in its campaign, adding a class level, and what a new level brings
 * (plan 20261206_plan_level_up.md, sections 1 and 2).
 *
 * How a campaign advances characters (`advancement`):
 * - `xp`: the level follows the Character Advancement table
 * - `milestone`: the DM grants levels
 * - `free`: players level up on their own (always outside a campaign)
 *
 * All functions are pure.
 */
import { pruneChoices, resolveBuild, type ResolvedBuild } from './choices.ts';
import type { RulesContent } from './content.ts';
import { refKey } from './content.ts';
import { deriveFromResolved } from './derive.ts';
import { averageHitDie, laterLevelDice } from './hitPoints.ts';
import { levelOrderOf } from './levelOrder.ts';
import { multiclassesOf } from './multiclass.ts';
import type { Advancement, CharacterBuild, CharacterSheet, ChoiceSlot, DerivedFeature } from './types.ts';
import { MAX_LEVEL, MIN_LEVEL } from './validate.ts';

export { ADVANCEMENTS, type Advancement } from './types.ts';

/** Character Advancement table: Experience Points needed for levels 1 to 20 (index 0 = level 1) */
export const XP_THRESHOLDS: readonly number[] = [
  0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000, 85000, 100000, 120000, 140000, 165000, 195000, 225000, 265000, 305000, 355000,
];

/** Experience Points needed for a level (1 to 20) */
export const xpForLevel = (level: number): number => XP_THRESHOLDS[Math.min(MAX_LEVEL, Math.max(MIN_LEVEL, Math.trunc(level))) - 1];

/** The level an Experience Point total reaches */
export function levelForXp(xp: number): number {
  let level = MIN_LEVEL;
  for (let index = 1; index < XP_THRESHOLDS.length; index++) if (xp >= XP_THRESHOLDS[index]) level = index + 1;
  return level;
}

export interface XpProgress {
  /** Level the total reaches */
  level: number;
  /** Threshold of that level */
  floor: number;
  /** Threshold of the next level; null at level 20 */
  next: number | null;
  /** Progress from `floor` to `next`, 0 to 1 (1 at level 20) */
  ratio: number;
}

/** Progress of an Experience Point total toward the next level, for the XP bar */
export function xpProgress(xp: number): XpProgress {
  const total = Math.max(0, Math.trunc(xp));
  const level = levelForXp(total);
  const floor = xpForLevel(level);
  const next = level < MAX_LEVEL ? xpForLevel(level + 1) : null;
  const ratio = next === null ? 1 : (total - floor) / (next - floor);
  return { level, floor, next, ratio: Math.min(1, Math.max(0, ratio)) };
}

export interface XpChange {
  /** Level whose way to the next one the bar shows: the sheet's, or a higher one the points reach before and after */
  level: number;
  /** Progress before and after, 0 to 1 */
  before: number;
  after: number;
  /** Highest level the points reach afterwards, when the sheet doesn't have it yet */
  reached: number | null;
  /** Points still missing for the next level; null at level 20 and once it is reached */
  missing: number | null;
  /** The points fall below what the sheet's level needs; the level stays */
  below: boolean;
}

/** How a total changes on the bar when points are given or taken away */
export function xpChange(before: number, after: number, sheetLevel: number): XpChange {
  const level = Math.max(sheetLevel, levelForXp(Math.min(before, after)));
  const floor = xpForLevel(level);
  const next = level < MAX_LEVEL ? xpForLevel(level + 1) : null;
  const ratio = (xp: number) => (next === null ? (xp >= floor ? 1 : 0) : Math.min(1, Math.max(0, (xp - floor) / (next - floor))));
  const reached = levelForXp(after);
  return {
    level,
    before: ratio(before),
    after: ratio(after),
    reached: reached > sheetLevel ? reached : null,
    missing: next !== null && after < next ? next - after : null,
    below: after < xpForLevel(sheetLevel),
  };
}

export interface EarnedLevelInput {
  advancement: Advancement;
  /** Experience Points of the character (`xp`) */
  xp?: number;
  /** Highest level the DM granted (`milestone`) */
  grantedLevel?: number | null;
  /** The character never earns less than this: the level it joined with or started at */
  floor?: number;
}

/** The highest level a character may have */
export function earnedLevel({ advancement, xp = 0, grantedLevel = null, floor = MIN_LEVEL }: EarnedLevelInput): number {
  if (advancement === 'free') return MAX_LEVEL;
  const earned = advancement === 'xp' ? levelForXp(xp) : (grantedLevel ?? MIN_LEVEL);
  return Math.min(MAX_LEVEL, Math.max(floor, earned, MIN_LEVEL));
}

/** True when the character may gain a level now */
export const levelUpAvailable = (build: CharacterBuild, earned: number): boolean => build.level < MAX_LEVEL && earned > build.level;

/**
 * Classes the next level can go to: the character's classes, and with
 * `multiclass` every other class of the content. Prerequisites (13 in the
 * primary ability) are checked by validation, so the wizard can show them.
 */
export function levelUpClassChoices(build: CharacterBuild, content: RulesContent, multiclass: boolean): string[] {
  const own = [build.class, ...multiclassesOf(build).map((entry) => entry.class)].filter((ref): ref is string => ref !== null);
  if (!multiclass) return own;
  const keys = new Set(own.map(refKey));
  return [...own, ...content.list('class').map((entry) => entry.ref).filter((ref) => !keys.has(refKey(ref)))];
}

/**
 * The build one level higher, the new level going to `classRef`: the first
 * class, a further class, or a new further class. Records the order of
 * levels (`levelOrder`). Returns null at level 20 or without a first class.
 */
export function addClassLevel(build: CharacterBuild, classRef: string): CharacterBuild | null {
  if (!build.class || build.level >= MAX_LEVEL) return null;
  const order = [...levelOrderOf(build), classRef];
  const further = multiclassesOf(build);
  let multiclass = further;
  if (refKey(classRef) !== refKey(build.class)) {
    const index = further.findIndex((entry) => refKey(entry.class) === refKey(classRef));
    multiclass = index >= 0 ? further.map((entry, at) => (at === index ? { ...entry, level: entry.level + 1 } : entry)) : [...further, { class: classRef, level: 1 }];
  } else if (classRef !== build.class) {
    // The same class under an updated reference counts as the first class
    order[order.length - 1] = build.class;
  }
  return { ...build, level: build.level + 1, ...(multiclass.length > 0 ? { multiclass: [...multiclass] } : {}), levelOrder: order };
}

/** Hit points of one new level: the fixed value, a roll, or not decided yet */
export type LevelUpHitPoints = 'fixed' | number | null;

/**
 * A replacement a new level allows (SRD 5.2.1, e.g. "Whenever you gain a
 * Bard level, you can replace one of your cantrips"): in `slot`, `remove`
 * gives way to `add`. `add` is empty while the player hasn't chosen yet.
 */
export interface LevelUpSwap {
  /** Index of the new level (0 = the first new level) */
  level: number;
  slot: string;
  remove: string;
  add: string;
}

/** The player's decisions in the level-up wizard, one entry per new level */
export interface LevelUpPlan {
  /** Class that gains each new level */
  classes: string[];
  hitPoints: LevelUpHitPoints[];
  /** Picks for the slots the new levels open or enlarge (whole pick lists, before replacements) */
  choices: Record<string, string[]>;
  /** At most one per new level and slot (or group of slots); applied after `choices` */
  swaps?: LevelUpSwap[];
}

/**
 * Slots whose picks a new level of `classRef` may replace, by slot id, with
 * the key of the replacement they share: the rules of that class
 * (`levelUpSwaps`) and of every feat the character has (any new level).
 */
export function levelUpSwapRules(resolved: ResolvedBuild, classRef: string): Map<string, string> {
  const rules = new Map<string, string>();
  const add = (prefix: string, list: readonly { slot: string; group?: string }[] | undefined) => {
    for (const rule of list ?? []) rules.set(`${prefix}.${rule.slot}`, rule.group ? `${prefix}#${rule.group}` : `${prefix}.${rule.slot}`);
  };
  const cls = resolved.classes.find((entry) => refKey(entry.entry.ref) === refKey(classRef));
  if (cls) add(cls.prefix, cls.entry.data.levelUpSwaps);
  for (const feat of resolved.feats) add(feat.prefix, feat.entry.data.levelUpSwaps);
  return rules;
}

/** A slot the new level may replace a pick in, with the picks it had before */
export interface LevelUpSwapSlot {
  /** The slot after the new level (its options are the eligible replacements) */
  slot: ChoiceSlot;
  /** Picks before the new level, the ones the player may replace */
  picks: string[];
  /** Slots with the same group share one replacement per level */
  group: string;
}

/** The slots a new level of `classRef` allows a replacement in: rules of the class and feats, picks made before */
export function levelUpSwapSlots(before: ResolvedBuild, after: ResolvedBuild, classRef: string): LevelUpSwapSlot[] {
  const rules = levelUpSwapRules(after, classRef);
  const result: LevelUpSwapSlot[] = [];
  for (const slot of after.slots) {
    const group = rules.get(slot.id);
    if (group === undefined || !slot.options) continue;
    // What the class always prepares from this level on takes no place any more: neither to replace nor to learn
    const placeless = after.placeless.get(slot.id)?.spells;
    const picks = [...new Set(before.picks.get(slot.id) ?? [])].filter((value) => !placeless?.has(value));
    if (picks.length > 0) result.push({ slot: placeless ? { ...slot, options: slot.options.filter((value) => !placeless.has(value)) } : slot, picks, group });
  }
  return result;
}

/** The complete swaps of the first `count` levels, in level order */
const planSwaps = (plan: LevelUpPlan, count: number): LevelUpSwap[] =>
  (plan.swaps ?? []).filter((swap) => swap.level >= 0 && swap.level < count && swap.add && swap.add !== swap.remove).sort((a, b) => a.level - b.level);

/**
 * Applies the replacements level by level: the class that gains the level
 * must allow the slot, `remove` must be picked and `add` must be an option
 * of the slot at that level and not picked yet. Others are skipped; at most
 * one applies per level and slot (or group of slots). `swaps`: those that did.
 */
function applySwaps(levels: CharacterBuild[], plan: LevelUpPlan, choices: Record<string, string[]>, content: RulesContent): { choices: Record<string, string[]>; swaps: LevelUpSwap[] } {
  let result = choices;
  const swaps: LevelUpSwap[] = [];
  const applied = new Set<string>();
  for (const swap of planSwaps(plan, levels.length)) {
    const resolved = resolveBuild({ ...levels[swap.level], choices: result }, content);
    const group = levelUpSwapRules(resolved, plan.classes[swap.level]).get(swap.slot);
    const key = `${swap.level}|${group}`;
    if (group === undefined || applied.has(key)) continue;
    const slot = resolved.slots.find((candidate) => candidate.id === swap.slot);
    const picks = resolved.picks.get(swap.slot) ?? [];
    if (!slot?.options?.includes(swap.add) || !picks.includes(swap.remove) || picks.includes(swap.add)) continue;
    const stored = result[swap.slot] ?? [];
    const index = stored.indexOf(swap.remove);
    if (index < 0) continue;
    result = { ...result, [swap.slot]: stored.map((pick, at) => (at === index ? swap.add : pick)) };
    applied.add(key);
    swaps.push(swap);
  }
  return { choices: result, swaps };
}

/**
 * Undoes replacements of `slot` on a pick list, highest level first: the
 * wizard stores pick lists before replacements (`LevelUpPlan.choices`).
 * `swaps`: those that applied (`appliedSwaps`); one that waits in the plan
 * without effect has nothing to undo.
 */
export function withoutSwaps(swaps: readonly LevelUpSwap[], slot: string, picks: readonly string[]): string[] {
  let result = [...picks];
  for (const swap of [...swaps].reverse()) {
    if (swap.slot !== slot) continue;
    const index = result.indexOf(swap.add);
    if (index >= 0 && !result.includes(swap.remove)) result = result.map((pick, at) => (at === index ? swap.remove : pick));
  }
  return result;
}

/**
 * What replacements that applied (`appliedSwaps`) come to: A by B and later B
 * by C is A by C, and what comes back in the end is no replacement. `resolved`
 * is the build after these levels.
 */
export function netSwaps(swaps: readonly LevelUpSwap[], resolved: ResolvedBuild): Omit<LevelUpSwap, 'level'>[] {
  const net: Omit<LevelUpSwap, 'level'>[] = [];
  for (const { slot, remove, add } of swaps) {
    const earlier = net.find((swap) => swap.slot === slot && swap.add === remove);
    if (earlier) earlier.add = add;
    else net.push({ slot, remove, add });
  }
  return net.filter(({ slot, remove, add }) => remove !== add && (resolved.picks.get(slot) ?? []).includes(add));
}

/** The builds after each of the first `count` levels, before any pick of the plan */
function levelSteps(base: CharacterBuild, plan: LevelUpPlan, count: number): CharacterBuild[] {
  const steps: CharacterBuild[] = [];
  for (const classRef of plan.classes.slice(0, count)) {
    const next = addClassLevel(steps.at(-1) ?? base, classRef);
    if (!next) break;
    steps.push(next);
  }
  return steps;
}

/** The replacements of the first `count` levels that take effect, in level order */
export const appliedSwaps = (base: CharacterBuild, plan: LevelUpPlan, count: number, content: RulesContent): LevelUpSwap[] =>
  applySwaps(levelSteps(base, plan, count), plan, { ...base.choices, ...plan.choices }, content).swaps;

/**
 * The build after the first `count` levels of the plan. Hit points: the
 * fixed value (half the die plus one) is also a valid roll, so a character
 * that took fixed values so far and rolls now keeps its maximum: earlier
 * levels are stored as their fixed value. Picks of slots the build doesn't
 * have (yet) are dropped. Replacements (`swaps`) apply on top of the picks.
 */
export function applyLevelUp(base: CharacterBuild, plan: LevelUpPlan, count: number, content: RulesContent): CharacterBuild {
  const steps = levelSteps(base, plan, count);
  let build = steps.at(-1) ?? base;
  const added = build.level - base.level;
  const chosen = plan.hitPoints.slice(0, added);
  if (added > 0 && (base.hitPoints.method === 'rolled' || chosen.some((value) => typeof value === 'number'))) {
    const dice = laterLevelDice(resolveBuild(build, content));
    const known = base.level - 1;
    const earlier = base.hitPoints.method === 'rolled' ? base.hitPoints.rolls.slice(0, known) : dice.slice(0, known).map(averageHitDie);
    const rolls = [...earlier];
    for (let index = 0; index < added; index++) {
      const value = chosen[index] ?? null;
      const die = dice[known + index];
      if (value === null || die === undefined || rolls.length !== known + index) break;
      rolls.push(value === 'fixed' ? averageHitDie(die) : value);
    }
    build = { ...build, hitPoints: { method: 'rolled', rolls } };
  }
  const { choices } = applySwaps(steps, plan, { ...base.choices, ...plan.choices }, content);
  return pruneChoices({ ...build, choices }, content);
}

/** True when every new level of the first `count` has its hit points */
export const levelUpHitPointsDone = (plan: LevelUpPlan, count: number): boolean => plan.hitPoints.slice(0, count).every((value) => value !== null) && plan.hitPoints.length >= count;

/** A value of the sheet that changed with the new level */
export type LevelUpValue =
  | { kind: 'max-hp' | 'proficiency-bonus' | 'hit-dice'; before: number; after: number }
  | { kind: 'spell-slots'; before: number[]; after: number[] }
  | { kind: 'pact-slots'; before: { count: number; level: number } | null; after: { count: number; level: number } | null }
  | { kind: 'counter'; key: string; before: number | string | null; after: number | string };

export interface LevelUpChanges {
  /** Choices the new level opens: new slots, or slots with a higher count (`added` more picks) */
  slots: { slot: ChoiceSlot; added: number; isNew: boolean }[];
  /** Features the character didn't have before */
  features: DerivedFeature[];
  values: LevelUpValue[];
}

const featureKey = (feature: DerivedFeature) => `${feature.source}|${feature.ref}|${feature.key}|${feature.level}`;
const sharedSlots = (sheet: CharacterSheet) => sheet.spellcastingClasses.find((info) => info.spellSlots.length > 0)?.spellSlots ?? [];
const pactSlots = (sheet: CharacterSheet) => sheet.spellcastingClasses.find((info) => info.pactSlots)?.pactSlots ?? null;
const sameList = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((value, index) => value === b[index]);

/**
 * What a new level brings: compares the resolved builds before and after
 * `addClassLevel` (and after picks for the new slots, which don't change
 * the result). Old choices are not listed.
 */
export function levelUpChanges(content: RulesContent, before: CharacterBuild, after: CharacterBuild): LevelUpChanges {
  return changesBetween(resolveBuild(before, content), resolveBuild(after, content), content);
}

export function changesBetween(before: ResolvedBuild, after: ResolvedBuild, content: RulesContent): LevelUpChanges {
  const counts = new Map(before.slots.map((slot) => [slot.id, slot.count]));
  const slots: LevelUpChanges['slots'] = [];
  for (const slot of after.slots) {
    const count = counts.get(slot.id);
    if (count === undefined) slots.push({ slot, added: slot.count, isNew: true });
    else if (slot.count > count) slots.push({ slot, added: slot.count - count, isNew: false });
  }

  const known = new Set(before.features.map(featureKey));
  const features = after.features.filter((feature) => !known.has(featureKey(feature)));

  const sheetBefore = deriveFromResolved(before, content);
  const sheetAfter = deriveFromResolved(after, content);
  const values: LevelUpValue[] = [];
  const number = (kind: 'max-hp' | 'proficiency-bonus' | 'hit-dice', a: number, b: number) => {
    if (a !== b) values.push({ kind, before: a, after: b });
  };
  number('max-hp', sheetBefore.hitPoints.max, sheetAfter.hitPoints.max);
  number('proficiency-bonus', sheetBefore.proficiencyBonus, sheetAfter.proficiencyBonus);
  number('hit-dice', sheetBefore.hitPoints.hitDice, sheetAfter.hitPoints.hitDice);
  const slotsBefore = sharedSlots(sheetBefore);
  const slotsAfter = sharedSlots(sheetAfter);
  if (!sameList(slotsBefore, slotsAfter)) values.push({ kind: 'spell-slots', before: [...slotsBefore], after: [...slotsAfter] });
  const pactBefore = pactSlots(sheetBefore);
  const pactAfter = pactSlots(sheetAfter);
  if (pactBefore?.count !== pactAfter?.count || pactBefore?.level !== pactAfter?.level) values.push({ kind: 'pact-slots', before: pactBefore, after: pactAfter });
  for (const [key, value] of Object.entries(sheetAfter.counters)) {
    const previous = sheetBefore.counters[key] ?? null;
    if (previous !== value) values.push({ kind: 'counter', key, before: previous, after: value });
  }
  return { slots, features, values };
}
