/**
 * Effects of the homebrew grants (plan
 * 20261215_plan_homebrew_mechanics_and_reserve.md, A, phase M2): amounts,
 * limited uses of feats and species, Advantage and Disadvantage, senses,
 * temporary hit points after rests and drawbacks. The SRD content uses none
 * of them; campaign feats, backgrounds and species do.
 */
import type { ActionCondition, ActionGrant, Amount, CounterRecharge, RerollRoll, RollModeKind, RollTarget, Sense } from '../../srd/schema.ts';
import { ABILITIES, type Ability, type Condition, type DamageType, type Skill } from '../../srd/vocabulary.ts';
import type { LocalizedText } from '../../srd/content.ts';
import type { ActAction } from '../../play/standardActions.ts';
import { abilityModifier } from './abilities.ts';
import type { ResolvedBuild } from './choices.ts';
import { refKey } from './content.ts';
import type { AbilityScores } from './types.ts';

/** What an amount depends on */
export interface AmountContext {
  level: number;
  proficiencyBonus: number;
  scores: AbilityScores;
}

/** The number an amount stands for; ability modifiers count at least `minimum` (default 1) */
export function amountOf(amount: Amount, context: AmountContext): number {
  if (typeof amount === 'number') return amount;
  if (amount === 'proficiency') return context.proficiencyBonus;
  if ('perLevel' in amount) return amount.perLevel * context.level;
  return Math.max(amount.minimum ?? 1, abilityModifier(context.scores[amount.ability]));
}

/** A counter of uses from a feat, background or species; the key is unique on the sheet and in the play state */
export interface GrantUse {
  key: string;
  name: LocalizedText;
  max: number;
  recharge: CounterRecharge;
}

/** Advantage or Disadvantage a trait gives on the character's own rolls */
export interface TraitRollMode {
  mode: RollModeKind;
  on: RollTarget;
  skills?: readonly Skill[];
  abilities?: readonly Ability[];
  against?: readonly Condition[];
}

export interface TraitEffects {
  uses: GrantUse[];
  rollModes: TraitRollMode[];
  /** Ranges in feet; Darkvision is folded into the sheet's `darkvision` */
  senses: Partial<Record<Exclude<Sense, 'darkvision'>, number>>;
  darkvision: number;
  /** Temporary hit points after a Long Rest (`long`) or after any rest (`short`); the largest counts */
  restTempHp: { short: number; long: number };
  /** Temporary hit points the character gains by spending one use (key of `uses`) */
  useTempHp: { use: string; amount: number }[];
  drawbacks: LocalizedText[];
  saveProficiencies: Ability[];
  /** Save DCs of homebrew features: 8 + Proficiency Bonus + the ability's modifier */
  saveDcs: TraitSaveDc[];
  /** Extra spell slots by level (index 0 = level 1); empty without any */
  spellSlots: number[];
  extraDamage: TraitExtraDamage[];
  rerolls: TraitReroll[];
  actions: TraitAction[];
}

/** A re-roll the character may use: spends one use (play state key `use`) */
export interface TraitReroll {
  name: LocalizedText;
  rolls: readonly RerollRoll[];
  whose: 'own' | 'against';
  use: string;
  keep: 'new' | 'better' | 'choose';
}

/** An action of a feature, trait or feat with its numbers worked out (`ActionGrant`) */
export interface TraitAction {
  /** Unique on the sheet: the entry and the action's place among its actions */
  key: string;
  name: LocalizedText;
  cost: ActionGrant['cost'];
  does: ActionGrant['does'];
  /** Play state key of the uses it spends */
  use?: string;
  /** Class counter it spends instead; classes without it act uncounted */
  counter?: string;
  spend: number;
  /** Healing or damage (`2d10+3`, `4`) */
  formula?: string;
  damageType?: DamageType;
  save?: { ability: Ability; dc: number; half: boolean };
  condition?: ActionCondition;
  attack?: { bonus: number; ranged?: true };
  acts?: readonly ActAction[];
}

export interface TraitExtraDamage {
  name: LocalizedText;
  dice: string;
  damageType: DamageType;
  when?: LocalizedText;
  oncePerTurn?: boolean;
}

export interface TraitSaveDc {
  name: LocalizedText;
  ability: Ability;
  dc: number;
}

/** Slot counts with extra slots added (index 0 = level 1) */
export function withExtraSlots(slots: readonly number[], extra: readonly number[]): number[] {
  return Array.from({ length: Math.max(slots.length, extra.length) }, (_, index) => (slots[index] ?? 0) + (extra[index] ?? 0));
}

/** Senses beside Darkvision, in the order the sheet lists them */
export const OTHER_SENSES = ['blindsight', 'tremorsense', 'truesight'] as const;

/** Play state key of a grant's uses */
export const grantUseKey = (ref: string, key: string) => `grant:${refKey(ref)}.${key}`;

/** Dice of the level plus the bonus as one formula; at least 1 without dice, null when the action has no number */
function actionFormula(grant: ActionGrant, context: AmountContext): string | null {
  const dice = [...(grant.higher ?? [])].sort((a, b) => b.level - a.level).find((step) => step.level <= context.level)?.dice ?? grant.dice;
  const { bonus } = grant;
  if (bonus === undefined) return dice ?? null;
  // A modifier counts as it is, also below 0, unless the grant names a minimum
  const plus = typeof bonus === 'object' && 'ability' in bonus && bonus.minimum === undefined ? abilityModifier(context.scores[bonus.ability]) : amountOf(bonus, context);
  if (!dice) return String(Math.max(1, plus));
  return plus === 0 ? dice : `${dice}${plus > 0 ? '+' : ''}${plus}`;
}

/** `context.level` is the class level for class features, the character level otherwise, as for `at` */
function traitAction(grant: ActionGrant, ref: string, key: string, context: AmountContext): TraitAction {
  const formula = actionFormula(grant, context);
  return {
    key,
    name: grant.name,
    cost: grant.cost,
    does: grant.does,
    ...(grant.use ? { use: grantUseKey(ref, grant.use) } : {}),
    ...(grant.counter ? { counter: grant.counter } : {}),
    spend: grant.spend ?? 1,
    ...(formula ? { formula } : {}),
    ...(grant.damageType ? { damageType: grant.damageType } : {}),
    ...(grant.save ? { save: { ability: grant.save.ability, dc: 8 + context.proficiencyBonus + abilityModifier(context.scores[grant.save.dc]), half: grant.save.half } } : {}),
    ...(grant.condition ? { condition: grant.condition } : {}),
    ...(grant.attack ? { attack: { bonus: context.proficiencyBonus + abilityModifier(context.scores[grant.attack.ability]), ...(grant.attack.ranged ? { ranged: true as const } : {}) } } : {}),
    ...(grant.acts ? { acts: grant.acts } : {}),
  };
}

export function traitEffects(resolved: ResolvedBuild, context: AmountContext): TraitEffects {
  const effects: TraitEffects = { uses: [], rollModes: [], senses: {}, darkvision: 0, restTempHp: { short: 0, long: 0 }, useTempHp: [], drawbacks: [], saveProficiencies: [], saveDcs: [], spellSlots: [], extraDamage: [], rerolls: [], actions: [] };
  const saves = new Set<Ability>();
  for (const { grant, ref, level } of resolved.grants) {
    switch (grant.type) {
      case 'uses': {
        const key = grantUseKey(ref, grant.key);
        const max = amountOf(grant.amount, context);
        if (max > 0 && !effects.uses.some((use) => use.key === key)) effects.uses.push({ key, name: grant.name, max, recharge: grant.recharge });
        break;
      }
      case 'roll-mode':
        effects.rollModes.push({
          mode: grant.mode,
          on: grant.on,
          ...(grant.skills ? { skills: grant.skills } : {}),
          ...(grant.abilities ? { abilities: grant.abilities } : {}),
          ...(grant.against ? { against: grant.against } : {}),
        });
        break;
      case 'sense':
        if (grant.sense === 'darkvision') effects.darkvision = Math.max(effects.darkvision, grant.range);
        else effects.senses[grant.sense] = Math.max(effects.senses[grant.sense] ?? 0, grant.range);
        break;
      case 'temp-hit-points':
        if (grant.rest) effects.restTempHp[grant.rest] = Math.max(effects.restTempHp[grant.rest], amountOf(grant.amount, context));
        else if (grant.use) effects.useTempHp.push({ use: grantUseKey(ref, grant.use), amount: amountOf(grant.amount, context) });
        break;
      case 'drawback':
        effects.drawbacks.push(grant.text);
        break;
      case 'save-proficiency':
        for (const ability of grant.abilities) saves.add(ability);
        break;
      case 'extra-damage': {
        const { type: _type, at: _at, ...damage } = grant;
        effects.extraDamage.push(damage);
        break;
      }
      case 'reroll':
        effects.rerolls.push({ name: grant.name, rolls: grant.rolls, whose: grant.whose, use: grantUseKey(ref, grant.use), keep: grant.keep });
        break;
      case 'action': {
        const prefix = `action:${refKey(ref)}.`;
        const own = effects.actions.filter((action) => action.key.startsWith(prefix));
        const action = traitAction(grant, ref, `${prefix}${own.length + 1}`, { ...context, level: level ?? context.level });
        // A feature gained again at a later level brings its action once
        if (!own.some((entry) => JSON.stringify({ ...entry, key: '' }) === JSON.stringify({ ...action, key: '' }))) effects.actions.push(action);
        break;
      }
      case 'spell-slots':
        while (effects.spellSlots.length < grant.level) effects.spellSlots.push(0);
        effects.spellSlots[grant.level - 1] += grant.count;
        break;
      case 'save-dc':
        effects.saveDcs.push({ name: grant.name, ability: grant.ability, dc: 8 + context.proficiencyBonus + abilityModifier(context.scores[grant.ability]) });
        break;
      default:
        break;
    }
  }
  effects.saveProficiencies = ABILITIES.filter((ability) => saves.has(ability));
  return effects;
}

/** Whether the trait applies to a roll; `skill` and `ability` describe the roll */
/** `kind`: the roll kind of the roll log (check, skill, save, attack, spell-attack, initiative, ...) */
export function rollModeApplies(trait: TraitRollMode, kind: string, ability?: Ability, skill?: Skill): boolean {
  switch (trait.on) {
    case 'check':
      return kind === 'check' || kind === 'skill';
    case 'skill':
      return kind === 'skill' && skill !== undefined && (trait.skills ?? []).includes(skill);
    case 'save':
      // Saves against conditions depend on the cause, which the sheet doesn't know: shown, never applied
      return kind === 'save' && ability !== undefined && (trait.abilities ?? []).includes(ability);
    case 'attack':
      return kind === 'attack' || kind === 'spell-attack';
    case 'initiative':
      return kind === 'initiative';
  }
}
