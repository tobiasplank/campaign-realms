/**
 * `validateCharacterBuild`: complete check of all decisions of a build.
 *
 * Severities:
 * - `error`: breaks the rules (Strength 18 with point buy, a skill outside
 *   the class list, an unknown reference)
 * - `incomplete`: a decision is still missing
 * - `warning`: allowed but worth a look (unspent points, pending spell
 *   choices, picks left over from an earlier class)
 *
 * The owner's client checks before saving, the DM's client before approving
 * (plan section 6.5). Issues carry codes and params; the UI translates them.
 */
import type { ContentKind } from '../../srd/content.ts';
import { ABILITIES } from '../../srd/schema.ts';
import { resolvedAbilityScores, validateAbilityIncreases, validateAbilityScores, validateBackgroundBonus } from './abilities.ts';
import { alwaysPreparedSpells, maxPicksOf, resolveBuild, type ResolvedBuild } from './choices.ts';
import type { RulesContent } from './content.ts';
import { validatePurchases } from './equipment.ts';
import { laterLevelDice, validateHitPoints } from './hitPoints.ts';
import { isLevelOrderConsistent } from './levelOrder.ts';
import { MAX_MULTICLASSES, initialClassLevel, multiclassesOf, unmetPrerequisites } from './multiclass.ts';
import type { AbilityMethod, CharacterBuild, ChoiceSlot, Issue } from './types.ts';
import { isFormerRef } from './references.ts';

export const MIN_LEVEL = 1;
export const MAX_LEVEL = 20;

/** Limits set by the campaign (plan section 6.5, `campaigns.character_rules`) */
export interface RulesOptions {
  maxStartingLevel?: number;
  /**
   * Highest level the character has earned in its campaign (advancement.ts,
   * `earnedLevel`). Set for characters past creation; replaces
   * `maxStartingLevel` in the level check.
   */
  maxLevel?: number;
  abilityMethods?: readonly AbilityMethod[];
  /** false: no campaign content (`campaign:` references) in the build */
  homebrew?: boolean;
  /**
   * Rolled scores count only when rolled in the campaign's dice stream. Builds
   * carry no proof of that yet, so rolled scores get a warning for the DM.
   */
  rollsInStream?: boolean;
  /** Whether characters may have more than one class (phase 14); off by default in campaigns */
  multiclass?: boolean;
}

const CAMPAIGN_REF_PREFIX = 'campaign:';

/** All content references a build stores */
function buildReferences(build: CharacterBuild): string[] {
  return [
    build.class,
    ...multiclassesOf(build).map((entry) => entry.class),
    build.background,
    build.species,
    ...Object.values(build.choices).flat(),
    ...build.purchases.map((purchase) => purchase.item),
  ].filter((ref): ref is string => typeof ref === 'string');
}

export function validateCharacterBuild(build: CharacterBuild, content: RulesContent, options: RulesOptions = {}): Issue[] {
  return validateResolved(resolveBuild(build, content), content, options);
}

export function validateResolved(resolved: ResolvedBuild, content: RulesContent, options: RulesOptions = {}): Issue[] {
  const issues: Issue[] = [];
  const { build } = resolved;

  if (!Number.isInteger(build.level) || build.level < MIN_LEVEL || build.level > MAX_LEVEL) {
    issues.push({ severity: 'error', code: 'level.out-of-range', path: 'level', params: { min: MIN_LEVEL, max: MAX_LEVEL } });
  } else if (options.maxLevel !== undefined) {
    if (build.level > options.maxLevel) issues.push({ severity: 'error', code: 'level.not-earned', path: 'level', params: { earned: options.maxLevel } });
  } else if (options.maxStartingLevel !== undefined && build.level > options.maxStartingLevel) {
    issues.push({ severity: 'error', code: 'level.not-allowed', path: 'level', params: { max: options.maxStartingLevel } });
  }
  if (build.levelOrder && !isLevelOrderConsistent(build)) {
    issues.push({ severity: 'warning', code: 'level.order-mismatch', path: 'level' });
  }

  checkReference(issues, 'class', build.class, resolved.classEntry !== null);
  checkReference(issues, 'background', build.background, resolved.background !== null);
  checkReference(issues, 'species', build.species, resolved.species !== null);
  if (resolved.classEntry && !resolved.classLevel && initialClassLevel(build) >= 1) {
    const max = Math.max(...resolved.classEntry.data.levels.map((row) => row.level));
    issues.push({ severity: 'error', code: 'level.not-supported', path: 'level', params: { max } });
  }
  validateMulticlass(resolved, content, options, issues);

  validateAbilityScores(build.abilities, issues);
  if (build.abilities && options.abilityMethods && !options.abilityMethods.includes(build.abilities.method)) {
    issues.push({ severity: 'error', code: 'abilities.method-not-allowed', path: 'abilities', params: { method: build.abilities.method } });
  } else if (build.abilities?.method === 'rolled' && options.rollsInStream) {
    issues.push({ severity: 'warning', code: 'abilities.rolls-unverified', path: 'abilities' });
  }
  if (options.homebrew === false && buildReferences(build).some((ref) => ref.startsWith(CAMPAIGN_REF_PREFIX))) {
    issues.push({ severity: 'error', code: 'content.homebrew-not-allowed', path: 'class' });
  }
  if (resolved.background) {
    validateBackgroundBonus(build.backgroundBonus, resolved.background.data.abilityScores, build.abilities?.base ?? null, issues);
  }

  validateSlots(resolved, issues);
  validateDuplicates(resolved, content, issues);
  validateAbilityIncreases(resolved, issues);
  validateFeats(resolved, issues);
  validateClassOptions(resolved, issues);
  validateSpells(resolved, content, issues);
  validateHitPoints(build, laterLevelDice(resolved), issues);
  validatePurchases(resolved, content, issues);
  return issues;
}

/** True if the build has neither errors nor missing decisions */
export const isComplete = (issues: readonly Issue[]): boolean =>
  !issues.some((issue) => issue.severity === 'error' || issue.severity === 'incomplete');

function checkReference(issues: Issue[], kind: ContentKind, value: string | null, found: boolean): void {
  if (!value) issues.push({ severity: 'incomplete', code: `${kind}.missing`, path: kind });
  // A choice from a previous campaign: the player picks a replacement (plan section 7.9)
  else if (isFormerRef(value)) issues.push({ severity: 'incomplete', code: 'content.former', path: kind, params: { ref: value } });
  else if (!found) issues.push({ severity: 'error', code: 'content.unknown', path: kind, params: { ref: value } });
}

function validateSlots(resolved: ResolvedBuild, issues: Issue[]): void {
  const known = new Set(resolved.slots.map((slot) => slot.id));
  for (const slot of resolved.slots) {
    const raw = resolved.build.choices[slot.id] ?? [];
    const path = slot.id;
    const times = new Map<string, number>();
    for (const value of raw) times.set(value, (times.get(value) ?? 0) + 1);
    if ([...times].some(([value, n]) => n > maxPicksOf(slot, value))) issues.push({ severity: 'error', code: 'choice.duplicate', path });
    if (slot.options === null) {
      if (raw.length < slot.count) issues.push({ severity: 'warning', code: 'choice.pending', path, params: { count: slot.count } });
      continue;
    }
    for (const value of raw) {
      if (isFormerRef(value)) issues.push({ severity: 'incomplete', code: 'content.former', path, params: { ref: value } });
      else if (!slot.options.includes(value)) issues.push({ severity: 'error', code: 'choice.invalid', path, params: { value } });
    }
    if (raw.length > slot.count) issues.push({ severity: 'error', code: 'choice.too-many', path, params: { count: slot.count } });
    else if (raw.length < slot.count) {
      const available = slot.options.length;
      // A slot that can't be filled (e.g. expertise without enough proficiencies) is an error, not a missing decision.
      const severity = available < slot.count ? 'error' : 'incomplete';
      issues.push({ severity, code: severity === 'error' ? 'choice.not-enough-options' : 'choice.incomplete', path, params: { count: slot.count, picked: raw.length } });
    }
  }
  for (const id of Object.keys(resolved.build.choices)) {
    if (!known.has(id)) issues.push({ severity: 'warning', code: 'choice.unused', path: id });
  }
}

const PROFICIENCY_KINDS: readonly ChoiceSlot['kind'][] = ['skill', 'skill-or-tool', 'tool', 'language'];

/**
 * A proficiency the character already has from another source can't be
 * picked again; the player picks a different one instead.
 */
function validateDuplicates(resolved: ResolvedBuild, content: RulesContent, issues: Issue[]): void {
  const fixed = new Set<string>();
  for (const { grant } of resolved.grants) {
    if (grant.type !== 'proficiency') continue;
    for (const skill of grant.skills ?? []) fixed.add(skill);
    for (const tool of grant.tools ?? []) fixed.add(content.resolve('item', tool) ?? tool);
    for (const language of grant.languages ?? []) fixed.add(content.resolve('language', language) ?? language);
  }
  const seen = new Set<string>();
  for (const slot of resolved.slots) {
    if (!PROFICIENCY_KINDS.includes(slot.kind)) continue;
    for (const value of resolved.picks.get(slot.id) ?? []) {
      if (fixed.has(value) || seen.has(value)) {
        issues.push({ severity: 'error', code: 'choice.already-proficient', path: slot.id, params: { value } });
      }
      seen.add(value);
    }
  }
  // The same spell from two slots (e.g. a species cantrip and a class cantrip)
  const spells = new Set<string>();
  for (const slot of resolved.slots) {
    if (slot.kind !== 'cantrip' && slot.kind !== 'spell') continue;
    for (const value of resolved.picks.get(slot.id) ?? []) {
      if (spells.has(value)) issues.push({ severity: 'error', code: 'spell.already-known', path: slot.id, params: { value } });
      spells.add(value);
    }
  }
  const masteries = new Set<string>();
  for (const slot of resolved.slots) {
    if (slot.kind !== 'weapon-mastery') continue;
    for (const value of resolved.picks.get(slot.id) ?? []) {
      if (masteries.has(value)) issues.push({ severity: 'error', code: 'choice.duplicate', path: slot.id, params: { value } });
      masteries.add(value);
    }
  }
}

function validateFeats(resolved: ResolvedBuild, issues: Issue[]): void {
  const scores = resolvedAbilityScores(resolved);
  const seen = new Set<string>();
  for (const feat of resolved.feats) {
    const path = feat.via;
    const data = feat.entry.data;
    if (seen.has(feat.ref) && !data.repeatable) issues.push({ severity: 'error', code: 'feat.duplicate', path, params: { ref: feat.ref } });
    seen.add(feat.ref);
    const prerequisite = data.prerequisite;
    if (!prerequisite) continue;
    if (prerequisite.level !== undefined && resolved.build.level < prerequisite.level) {
      issues.push({ severity: 'error', code: 'feat.prerequisite-level', path, params: { ref: feat.ref, level: prerequisite.level } });
    }
    if (prerequisite.minimumScore !== undefined) {
      const abilities = prerequisite.abilities ?? ABILITIES;
      if (!abilities.some((ability) => scores[ability] >= prerequisite.minimumScore!)) {
        issues.push({ severity: 'error', code: 'feat.prerequisite-score', path, params: { ref: feat.ref, score: prerequisite.minimumScore } });
      }
    }
    if (prerequisite.feature && !resolved.features.some((feature) => feature.key === prerequisite.feature)) {
      issues.push({ severity: 'error', code: 'feat.prerequisite-feature', path, params: { ref: feat.ref, feature: prerequisite.feature } });
    }
  }
}

/** Class options that need another option of the same list (Thirsting Blade needs Pact of the Blade) */
function validateClassOptions(resolved: ResolvedBuild, issues: Issue[]): void {
  for (const { list, option, via } of resolved.classOptions) {
    const required = option.prerequisite?.option;
    if (!required) continue;
    if (!resolved.classOptions.some((other) => other.list.key === list.key && other.option.key === required)) {
      issues.push({ severity: 'error', code: 'class-option.prerequisite', path: via, params: { option: option.key, required } });
    }
  }
}

/** A spell that a feature always prepares doesn't need one of the prepared spells */
function validateSpells(resolved: ResolvedBuild, content: RulesContent, issues: Issue[]): void {
  const always = new Set(alwaysPreparedSpells(resolved, content));
  for (const cls of resolved.classes) {
    const path = `${cls.prefix}.spells`;
    for (const value of resolved.picks.get(path) ?? []) {
      if (always.has(value)) issues.push({ severity: 'warning', code: 'spell.always-prepared', path, params: { value } });
    }
  }
}

/**
 * Further classes (phase 14): allowed by the campaign, known, each class
 * once, at least one level each with at least one level left for the first
 * class, and 13 in the primary abilities of every class.
 */
function validateMulticlass(resolved: ResolvedBuild, content: RulesContent, options: RulesOptions, issues: Issue[]): void {
  const { build } = resolved;
  const further = multiclassesOf(build);
  if (further.length === 0) return;
  const path = 'multiclass';
  if (options.multiclass === false) issues.push({ severity: 'error', code: 'multiclass.not-allowed', path });
  if (further.length > MAX_MULTICLASSES) issues.push({ severity: 'error', code: 'multiclass.too-many', path, params: { max: MAX_MULTICLASSES } });
  const seen = new Set<string>(resolved.classEntry ? [resolved.classEntry.ref] : []);
  further.forEach((entry, index) => {
    const itemPath = `${path}.${index}`;
    const classEntry = content.get('class', entry.class);
    if (isFormerRef(entry.class)) issues.push({ severity: 'incomplete', code: 'content.former', path: itemPath, params: { ref: entry.class } });
    else if (!classEntry) issues.push({ severity: 'error', code: 'content.unknown', path: itemPath, params: { ref: entry.class } });
    else {
      if (seen.has(classEntry.ref)) issues.push({ severity: 'error', code: 'multiclass.duplicate', path: itemPath, params: { ref: classEntry.ref } });
      seen.add(classEntry.ref);
      const max = Math.max(...classEntry.data.levels.map((row) => row.level));
      if (entry.level > max) issues.push({ severity: 'error', code: 'level.not-supported', path: itemPath, params: { max } });
    }
    if (!Number.isInteger(entry.level) || entry.level < 1) issues.push({ severity: 'error', code: 'multiclass.level-invalid', path: itemPath });
  });
  if (initialClassLevel(build) < 1) {
    issues.push({ severity: 'error', code: 'multiclass.levels-exceed', path, params: { level: build.level } });
  }
  const scores = resolvedAbilityScores(resolved);
  if (build.abilities) {
    for (const entry of unmetPrerequisites(resolved.classes.map((cls) => cls.entry), scores)) {
      issues.push({ severity: 'error', code: 'multiclass.prerequisite', path, params: { ref: entry.ref } });
    }
  }
}
