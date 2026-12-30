/**
 * Conditions of SRD 5.2.1 ("Rules Glossary") at the table: which conditions
 * a character has (set by the player, plus the ones that come with others
 * or with 0 hit points), and what they do to the character's own d20 rolls
 * and Speed.
 *
 * Only effects that always apply are automatic. Effects that depend on the
 * situation (Frightened while the source is in sight, Grappled against
 * targets other than the grappler, checks that need sight or hearing) stay
 * in the rules text the player reads.
 */
import type { Ability, Condition, Skill } from '../srd/schema';
import { rollModeApplies, type TraitRollMode } from '../rules/srd521/grantEffects';
import { CONDITIONS } from '../srd/vocabulary';
import type { RollMode } from './dice';
import type { RollKind } from './rollLog';

/** Conditions the player sets on or off; Exhaustion has levels instead */
export const TOGGLE_CONDITIONS = /* @__PURE__ */ CONDITIONS.filter((condition): condition is Exclude<Condition, 'exhaustion'> => condition !== 'exhaustion');
export type ToggleCondition = (typeof TOGGLE_CONDITIONS)[number];

/** The character dies at this Exhaustion level */
export const EXHAUSTION_MAX = 6;

/** Conditions that include others ("You have the Incapacitated condition") */
const INCLUDES: Partial<Record<Condition, readonly Condition[]>> = {
  paralyzed: ['incapacitated'],
  petrified: ['incapacitated'],
  stunned: ['incapacitated'],
  unconscious: ['incapacitated', 'prone'],
};

export interface ActiveCondition {
  condition: Condition;
  /** Where a condition the player didn't set comes from: another condition, or 0 hit points */
  from: Condition | 'zero-hp' | null;
}

/**
 * Every condition the character has: the set ones first (in the SRD
 * order), then the ones they include, Unconscious at 0 hit points, and
 * Exhaustion while it has a level.
 */
export function activeConditions(set: readonly ToggleCondition[], exhaustion: number, zeroHp: boolean): ActiveCondition[] {
  const result = new Map<Condition, ActiveCondition>();
  for (const condition of TOGGLE_CONDITIONS) if (set.includes(condition)) result.set(condition, { condition, from: null });
  if (zeroHp && !result.has('unconscious')) result.set('unconscious', { condition: 'unconscious', from: 'zero-hp' });
  for (const { condition } of [...result.values()]) {
    for (const included of INCLUDES[condition] ?? []) {
      if (!result.has(included)) result.set(included, { condition: included, from: condition });
    }
  }
  if (exhaustion > 0) result.set('exhaustion', { condition: 'exhaustion', from: null });
  return [...result.values()];
}

/** SRD 5.2.1 Exhaustion: D20 Tests drop by 2 per level */
export const exhaustionPenalty = (level: number): number => 2 * level;
/** SRD 5.2.1 Exhaustion: Speed drops by 5 feet per level */
export const exhaustedSpeed = (speed: number, level: number): number => Math.max(0, speed - 5 * level);

const SPEED_ZERO: readonly Condition[] = ['grappled', 'paralyzed', 'petrified', 'restrained', 'unconscious'];

/** Speed with conditions: 0 for the conditions that set it, minus 5 feet per Exhaustion level */
export function speedWithConditions(speed: number, active: readonly ActiveCondition[], exhaustion: number): number {
  if (active.some(({ condition }) => SPEED_ZERO.includes(condition))) return 0;
  return exhaustedSpeed(speed, exhaustion);
}

export interface RollAdjustment {
  /** Added to the roll: -2 per Exhaustion level on every D20 Test */
  modifier: number;
  advantage: Condition[];
  disadvantage: Condition[];
  /** The roll fails without rolling */
  autoFail: Condition[];
  /** Advantage or Disadvantage from homebrew traits (roll-mode grants) */
  traitAdvantage?: true;
  traitDisadvantage?: true;
}

const D20_TESTS: readonly RollKind[] = ['check', 'skill', 'save', 'initiative', 'attack', 'spell-attack', 'death-save'];
const ATTACKS: readonly RollKind[] = ['attack', 'spell-attack'];
/** Initiative is a Dexterity check */
const CHECKS: readonly RollKind[] = ['check', 'skill', 'initiative'];

/** What the character's conditions and traits do to one of their own rolls; `skill` names the skill of a skill check */
export function rollAdjustment(
  active: readonly ActiveCondition[],
  exhaustion: number,
  kind: RollKind,
  ability?: Ability,
  traits: readonly TraitRollMode[] = [],
  skill?: Skill,
): RollAdjustment {
  const has = (condition: Condition) => active.some((entry) => entry.condition === condition);
  const pick = (conditions: readonly Condition[]) => conditions.filter(has);
  const adjustment: RollAdjustment = { modifier: 0, advantage: [], disadvantage: [], autoFail: [] };
  if (!D20_TESTS.includes(kind)) return adjustment;
  adjustment.modifier = -exhaustionPenalty(exhaustion);
  if (ATTACKS.includes(kind)) {
    adjustment.disadvantage = pick(['blinded', 'poisoned', 'prone', 'restrained']);
    adjustment.advantage = pick(['invisible']);
  }
  if (CHECKS.includes(kind)) adjustment.disadvantage = pick(['poisoned']);
  if (kind === 'initiative') {
    adjustment.disadvantage = [...adjustment.disadvantage, ...pick(['incapacitated'])];
    adjustment.advantage = pick(['invisible']);
  }
  if (kind === 'save' && (ability === 'str' || ability === 'dex')) adjustment.autoFail = pick(['paralyzed', 'petrified', 'stunned', 'unconscious']);
  if (kind === 'save' && ability === 'dex') adjustment.disadvantage = pick(['restrained']);
  if (kind !== 'death-save') {
    const applying = traits.filter((trait) => rollModeApplies(trait, kind, ability, skill));
    if (applying.some((trait) => trait.mode === 'advantage')) adjustment.traitAdvantage = true;
    if (applying.some((trait) => trait.mode === 'disadvantage')) adjustment.traitDisadvantage = true;
  }
  return adjustment;
}

/** What conditions do to the character's own rolls by themselves */
export type RollEffect = 'advantage' | 'disadvantage' | 'autoFail' | 'penalty';

/** The conditions behind each effect that counts in own rolls, so the sheet can say so before the roll */
export function countingConditions(active: readonly ActiveCondition[], exhaustion: number): { effect: RollEffect; conditions: Condition[] }[] {
  const changed: Record<RollEffect, Set<Condition>> = { advantage: new Set(), disadvantage: new Set(), autoFail: new Set(), penalty: new Set(exhaustion > 0 ? ['exhaustion'] : []) };
  for (const kind of D20_TESTS) {
    for (const ability of ['str', 'dex'] as const) {
      const adjustment = rollAdjustment(active, 0, kind, ability);
      for (const effect of ['advantage', 'disadvantage', 'autoFail'] as const) adjustment[effect].forEach((condition) => changed[effect].add(condition));
    }
  }
  // What came with another condition counts under its name
  const named = (conditions: Set<Condition>) => [...new Set(active.filter((entry) => conditions.has(entry.condition)).map((entry) => (entry.from === null || entry.from === 'zero-hp' ? entry.condition : entry.from)))];
  return (['advantage', 'disadvantage', 'autoFail', 'penalty'] as const).map((effect) => ({ effect, conditions: named(changed[effect]) })).filter(({ conditions }) => conditions.length > 0);
}

/**
 * The mode of a roll from the player's choice and the conditions: any
 * Advantage and any Disadvantage cancel each other, several of one kind
 * count once (SRD 5.2.1, "Advantage" and "Disadvantage").
 */
export function combinedMode(chosen: RollMode, adjustment: RollAdjustment): RollMode {
  const advantage = chosen === 'advantage' || adjustment.advantage.length > 0 || adjustment.traitAdvantage === true;
  const disadvantage = chosen === 'disadvantage' || adjustment.disadvantage.length > 0 || adjustment.traitDisadvantage === true;
  if (advantage === disadvantage) return 'normal';
  return advantage ? 'advantage' : 'disadvantage';
}
