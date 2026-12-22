/**
 * Rules alignment (plan 20261206_plan_level_up.md, section 6): brings a
 * character in line with the rules of a campaign it joins, or of its
 * campaign after the DM changed them. Only what conflicts changes; skills,
 * feats, spells, equipment and story stay as they are.
 *
 * | Rule           | Conflict                     | Resolution                                       |
 * |----------------|------------------------------|--------------------------------------------------|
 * | homebrew       | campaign content in the build | references reduced as on duplicate (no choice)  |
 * | multiclass     | more than one class          | all levels in one class (player picks which)     |
 * | level          | higher than allowed          | levels removed, latest first or from one class   |
 * | abilityMethods | method not allowed           | scores of an allowed method in the same ranking  |
 *
 * Picks of slots the build no longer has are dropped (`pruneChoices`); new
 * slots (a kept further class becomes the first class) stay open for the
 * player to fill.
 */
import { ABILITIES, type Ability } from '../../srd/schema.ts';
import { rolledScore, STANDARD_ARRAY } from './abilities.ts';
import { maxPicksOf, pruneChoices, resolveBuild } from './choices.ts';
import { refKey, type RulesContent } from './content.ts';
import { averageHitDie } from './hitPoints.ts';
import { isLevelOrderConsistent, levelOrderOf } from './levelOrder.ts';
import { initialClassLevel, multiclassesOf } from './multiclass.ts';
import { isFormerRef, reduceReferences, type CharacterReferences } from './references.ts';
import type { AbilityMethod, AbilityScores, CharacterBuild } from './types.ts';

/** Campaign rules the alignment checks */
export interface ConformRules {
  abilityMethods: readonly AbilityMethod[];
  multiclass: boolean;
  homebrew: boolean;
  /** Highest level allowed; null to keep the level (a character already playing in the campaign) */
  maxLevel: number | null;
}

/** What the player decided; missing decisions take the suggestion */
export interface ConformDecisions {
  /** Class (reference) that keeps all levels when multiclassing isn't allowed */
  keepClass?: string;
  /** Class (reference) to take levels from first; null or missing: the latest levels */
  lowerFrom?: string | null;
  abilityMethod?: AbilityMethod;
  /** Six groups of four d6 when the chosen method is `rolled` */
  rolls?: number[][];
}

export type Conflict =
  | { kind: 'homebrew' }
  | { kind: 'multiclass'; classes: string[]; chosen: string }
  | { kind: 'level'; from: number; to: number; classes: string[]; chosen: string | null }
  | { kind: 'abilities'; from: AbilityMethod; methods: AbilityMethod[]; chosen: AbilityMethod; needsRolls: boolean };

export interface ConformResult {
  build: CharacterBuild;
  references: CharacterReferences;
  conflicts: Conflict[];
  /** False while a decision still needs input (rolls for `rolled`) */
  ready: boolean;
}

/** Point-buy scores the alignment suggests: 27 points, the same values as the Standard Array */
const POINT_BUY_SUGGESTION = STANDARD_ARRAY;

const CAMPAIGN_PREFIX = 'campaign:';

/** Content references of a build that point to campaign content */
function hasCampaignContent(build: CharacterBuild): boolean {
  const refs = [build.class, ...multiclassesOf(build).map((entry) => entry.class), build.background, build.species, ...Object.values(build.choices).flat(), ...build.purchases.map((p) => p.item), ...Object.values(build.training ?? {}).flat()];
  return refs.some((ref) => typeof ref === 'string' && ref.startsWith(CAMPAIGN_PREFIX));
}

/** Classes of a build, the first class first */
export const buildClasses = (build: CharacterBuild): string[] => (build.class ? [build.class, ...multiclassesOf(build).map((entry) => entry.class)] : []);

/** Levels of each class of a build */
function classLevels(build: CharacterBuild): Map<string, number> {
  const levels = new Map<string, number>();
  if (build.class) levels.set(build.class, initialClassLevel(build));
  for (const entry of multiclassesOf(build)) levels.set(entry.class, (levels.get(entry.class) ?? 0) + entry.level);
  return levels;
}

/** Hit die of each class, as far as the content knows it */
const hitDieOf = (content: RulesContent, ref: string): number | null => content.get('class', ref)?.data.hitDie ?? null;

/**
 * Moves the picks of a further class to the slots of the first class:
 * `mc.<key>.subclass…` becomes `subclass…`, `mc.<key>.…` becomes `class.…`.
 */
function promoteClassChoices(choices: Record<string, string[]>, ref: string): Record<string, string[]> {
  const prefix = `mc.${refKey(ref)}`;
  const result: Record<string, string[]> = {};
  for (const [id, picks] of Object.entries(choices)) {
    // Picks of the former first class don't apply to the kept class
    if (id === 'class' || id.startsWith('class.') || id === 'subclass' || id.startsWith('subclass.')) continue;
    if (id === `${prefix}.subclass` || id.startsWith(`${prefix}.subclass.`)) result[`subclass${id.slice(`${prefix}.subclass`.length)}`] = picks;
    else if (id.startsWith(`${prefix}.`)) result[`class${id.slice(prefix.length)}`] = picks;
    else result[id] = picks;
  }
  return result;
}

/** All levels in one class; hit point rolls of levels whose die changes become the fixed value */
function singleClass(build: CharacterBuild, keep: string, content: RulesContent): CharacterBuild {
  const order = levelOrderOf(build);
  const keepDie = hitDieOf(content, keep);
  const rolls =
    build.hitPoints.method === 'rolled'
      ? order.map((ref, index) => {
          const roll = build.hitPoints.rolls[index];
          if (keepDie === null) return roll;
          return ref === keep && roll !== undefined ? roll : averageHitDie(keepDie);
        })
      : build.hitPoints.rolls;
  const choices = keep === build.class ? build.choices : promoteClassChoices(build.choices, keep);
  const next: CharacterBuild = { ...build, class: keep, choices, hitPoints: { ...build.hitPoints, rolls: rolls.filter((roll): roll is number => roll !== undefined) } };
  delete next.multiclass;
  delete next.levelOrder;
  return next;
}

/** Removes levels down to `target`: from `from` first while it has levels to give, then the latest ones */
function lowerLevel(build: CharacterBuild, target: number, from: string | null): CharacterBuild {
  let current = build;
  const keepOrder = isLevelOrderConsistent(build);
  let order = levelOrderOf(build);
  let rolls = [...build.hitPoints.rolls];
  while (current.level > target && current.level > 1) {
    // Position in the order of the level to remove; the first level of the first class isn't in the order
    let index = from ? order.lastIndexOf(from) : -1;
    if (index < 0) index = order.length - 1;
    const ref = order[index];
    order = order.filter((_, position) => position !== index);
    rolls = rolls.filter((_, position) => position !== index);
    const multiclass = multiclassesOf(current)
      .map((entry) => (entry.class === ref && ref !== current.class ? { ...entry, level: entry.level - 1 } : entry))
      .filter((entry) => entry.level > 0);
    current = { ...current, level: current.level - 1, multiclass };
    if (multiclass.length === 0) delete current.multiclass;
  }
  const result: CharacterBuild = { ...current, hitPoints: { ...current.hitPoints, rolls: current.hitPoints.method === 'rolled' ? rolls.slice(0, Math.max(0, current.level - 1)) : rolls } };
  if (keepOrder && order.length > 0) result.levelOrder = order;
  else delete result.levelOrder;
  return result;
}

/** The values assigned to the abilities in the ranking of the old scores (highest stays highest) */
export function rankedScores(old: AbilityScores, values: readonly number[]): AbilityScores {
  const ranking = [...ABILITIES].sort((a, b) => old[b] - old[a] || ABILITIES.indexOf(a) - ABILITIES.indexOf(b));
  const sorted = [...values].sort((a, b) => b - a);
  const result = {} as Record<Ability, number>;
  ranking.forEach((ability, index) => (result[ability] = sorted[index]));
  return result;
}

/**
 * Picks the build's slots no longer allow: values outside a slot's options
 * and picks beyond its count (a lower level prepares fewer spells). The
 * earliest picks stay; `former:` references stay for the DM's review.
 */
function trimPicks(build: CharacterBuild, content: RulesContent): CharacterBuild {
  let current = pruneChoices(build, content);
  for (let round = 0; round < 4; round++) {
    let changed = false;
    const choices = { ...current.choices };
    for (const slot of resolveBuild(current, content).slots) {
      const picks = choices[slot.id];
      if (!picks) continue;
      const seen = new Map<string, number>();
      const kept = picks
        .filter((pick) => slot.options === null || slot.options.includes(pick) || isFormerRef(pick))
        .filter((pick) => {
          const count = (seen.get(pick) ?? 0) + 1;
          seen.set(pick, count);
          return count <= maxPicksOf(slot, pick);
        })
        .slice(0, slot.count);
      if (kept.length !== picks.length) {
        changed = true;
        if (kept.length > 0) choices[slot.id] = kept;
        else delete choices[slot.id];
      }
    }
    if (!changed) return current;
    current = pruneChoices({ ...current, choices }, content);
  }
  return current;
}

const methodOrder: readonly AbilityMethod[] = ['standard-array', 'point-buy', 'rolled', 'manual'];

export function conformBuild(
  input: CharacterBuild,
  references: CharacterReferences | undefined,
  content: RulesContent,
  rules: ConformRules,
  decisions: ConformDecisions = {},
): ConformResult {
  let build = input;
  let refs = references ?? {};
  const conflicts: Conflict[] = [];
  let ready = true;

  if (!rules.homebrew && hasCampaignContent(build)) {
    const reduced = reduceReferences(build, refs);
    build = reduced.build;
    refs = reduced.references;
    conflicts.push({ kind: 'homebrew' });
  }

  const classes = buildClasses(build);
  if (!rules.multiclass && classes.length > 1) {
    const levels = classLevels(build);
    const suggestion = classes.reduce((best, ref) => ((levels.get(ref) ?? 0) > (levels.get(best) ?? 0) ? ref : best), classes[0]);
    const chosen = decisions.keepClass && classes.includes(decisions.keepClass) ? decisions.keepClass : suggestion;
    conflicts.push({ kind: 'multiclass', classes, chosen });
    build = singleClass(build, chosen, content);
  }

  if (rules.maxLevel !== null && build.level > rules.maxLevel) {
    const target = Math.max(1, rules.maxLevel);
    const remaining = buildClasses(build);
    // Choosing only makes sense with more than one class
    const chosen = remaining.length > 1 && decisions.lowerFrom && remaining.includes(decisions.lowerFrom) ? decisions.lowerFrom : null;
    conflicts.push({ kind: 'level', from: build.level, to: target, classes: remaining.length > 1 ? remaining : [], chosen });
    build = lowerLevel(build, target, chosen);
  }

  if (build.abilities && rules.abilityMethods.length > 0 && !rules.abilityMethods.includes(build.abilities.method)) {
    const methods = methodOrder.filter((method) => rules.abilityMethods.includes(method));
    const chosen = decisions.abilityMethod && methods.includes(decisions.abilityMethod) ? decisions.abilityMethod : methods[0];
    const old = build.abilities.base;
    const rolls = decisions.rolls;
    const totals = rolls?.length === 6 ? rolls.map(rolledScore) : null;
    const rolled = totals && totals.every((total) => total !== null) ? (totals as number[]) : null;
    const needsRolls = chosen === 'rolled' && !rolled;
    conflicts.push({ kind: 'abilities', from: build.abilities.method, methods, chosen, needsRolls });
    if (chosen === 'standard-array') build = { ...build, abilities: { method: chosen, base: rankedScores(old, STANDARD_ARRAY) } };
    else if (chosen === 'point-buy') build = { ...build, abilities: { method: chosen, base: rankedScores(old, POINT_BUY_SUGGESTION) } };
    else if (chosen === 'manual') build = { ...build, abilities: { method: chosen, base: { ...old } } };
    else if (rolled && rolls) build = { ...build, abilities: { method: 'rolled', base: rankedScores(old, rolled), rolls: rolls.map((group) => [...group]) } };
    else ready = false;
  }

  if (conflicts.length > 0) build = trimPicks(build, content);
  return { build, references: refs, conflicts, ready };
}


/**
 * Whether the character conflicts with the rules, without content (the
 * welcome page decides with it whether to open the alignment page).
 */
export function hasRuleConflicts(build: CharacterBuild, rules: ConformRules): boolean {
  if (!rules.homebrew && hasCampaignContent(build)) return true;
  if (!rules.multiclass && buildClasses(build).length > 1) return true;
  if (rules.maxLevel !== null && build.level > rules.maxLevel) return true;
  return build.abilities !== null && rules.abilityMethods.length > 0 && !rules.abilityMethods.includes(build.abilities.method);
}
