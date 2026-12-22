/**
 * Features a character uses in a fight. Two sources: actions the rules
 * content itself describes (`action` grants of classes, subclasses, species,
 * backgrounds and feats, SRD or a campaign's own; plan
 * 20261222_plan_assistant_gaps.md, section 4), and a short table of SRD
 * 5.2.1 class features (plan 20261215_plan_session_one_feedback.md, S2)
 * whose numbers or kind no grant expresses. Shown, not enforced,
 * like the rest of the action economy (G5); the numbers come from the sheet
 * (Second Wind: 1d10 plus the Fighter level, Martial Arts: the sheet's
 * Unarmed Strike). Features neither source knows stay on the sheet.
 */
import { UNARMED_STRIKE, weaponAttacks } from '../play/attacks';
import type { ActAction } from '../play/standardActions';
import type { RulesContent } from '../rules/srd521/content';
import type { CharacterSheet } from '../rules/srd521/types';
import { grantUseKey, type TraitAction } from '../rules/srd521/grantEffects';
import { localize } from '../srd/content';
import type { GrantActionKind } from '../srd/schema';
import { formatMessage } from '../ui/format';
import { clip } from '../validate';
import { ATTACK_NAME_MAX, type AttackOption, type ExtraCost } from './events';

/**
 * How a feature acts: on the user alone (`self`), on a creature the user
 * picks (`target`), as healing of the user (`heal-self`), as healing out of
 * a pool whose amount the user chooses (`heal-pool`), as standard actions
 * taken as a Bonus Action (`acts`), as an attack (`attack`), or as healing,
 * damage or a saving throw of picked creatures
 */
export type FeatureKind = GrantActionKind;

interface FeatureRule {
  cost: ExtraCost;
  kind: FeatureKind;
  /** The class counter one use spends */
  use?: string;
  /** The feature's own uses instead of a class counter (key of its `uses` grant; the number follows an ability) */
  grantUse?: string;
}

/** SRD 5.2.1 class features by key (Rules: the class tables and feature texts) */
export const FEATURE_RULES: Readonly<Record<string, FeatureRule>> = {
  rage: { cost: 'bonus', kind: 'self', use: 'rages' },
  'second-wind': { cost: 'bonus', kind: 'heal-self', use: 'second-wind' },
  'bardic-inspiration': { cost: 'bonus', kind: 'target', grantUse: 'bardic-inspiration' },
  'cunning-action': { cost: 'bonus', kind: 'acts' },
  'steady-aim': { cost: 'bonus', kind: 'self' },
  'natures-veil': { cost: 'bonus', kind: 'self', grantUse: 'natures-veil' },
  'wild-shape': { cost: 'bonus', kind: 'self', use: 'wild-shape' },
  'innate-sorcery': { cost: 'bonus', kind: 'self', use: 'innate-sorcery' },
  'lay-on-hands': { cost: 'bonus', kind: 'heal-pool', use: 'lay-on-hands' },
  'wholeness-of-body': { cost: 'bonus', kind: 'heal-self', grantUse: 'wholeness-of-body' },
  'intimidating-presence': { cost: 'bonus', kind: 'self', grantUse: 'intimidating-presence' },
  'holy-nimbus': { cost: 'bonus', kind: 'self', grantUse: 'holy-nimbus' },
  'dragon-wings': { cost: 'bonus', kind: 'self', grantUse: 'dragon-wings' },
  'martial-arts': { cost: 'bonus', kind: 'attack' },
  'uncanny-dodge': { cost: 'reaction', kind: 'self' },
  'deflect-attacks': { cost: 'reaction', kind: 'self' },
};

/** Standard actions Cunning Action allows as a Bonus Action */
const CUNNING_ACTS: readonly ActAction[] = ['dash', 'disengage', 'hide'];

export interface FeatureAction {
  key: string;
  name: string;
  /** Missing: the Action of the turn */
  cost?: ExtraCost;
  kind: FeatureKind;
  use?: string;
  /** Uses one time costs, when more than one */
  spend?: number;
  /** Standard actions of an `acts` feature */
  acts?: readonly ActAction[];
  /** What the feature sends (all kinds but `acts`); its `cost` is the feature's */
  option?: AttackOption;
}

/** Texts the options need: the Unarmed Strike's name and the template of a feature's attack ("{weapon} ({feature})") */
export interface FeatureNames {
  unarmed: string;
  featureAttack: string;
}

/** An action grant as the fight's action */
function grantAction(action: TraitAction, sheet: CharacterSheet, locale: string): FeatureAction {
  const name = clip(localize(action.name, locale), ATTACK_NAME_MAX);
  const cost = action.cost === 'action' ? {} : { cost: action.cost };
  const use = action.use ?? (action.counter && typeof sheet.counters[action.counter] === 'number' ? action.counter : undefined);
  const base = { key: action.key, name, ...cost, kind: action.does, ...(use ? { use } : {}), ...(use && action.spend > 1 ? { spend: action.spend } : {}) };
  if (action.does === 'acts') return { ...base, acts: action.acts ?? [] };
  const formula = action.formula ?? null;
  const option: AttackOption = { name, toHit: 0, damage: null, ...cost };
  switch (action.does) {
    case 'attack':
      return { ...base, option: { ...option, toHit: action.attack?.bonus ?? 0, damage: formula, ...(action.attack?.ranged ? { ranged: true as const } : {}) } };
    case 'save':
      return { ...base, option: { ...option, damage: formula, ...(action.save ? { save: action.save } : {}), ...(action.condition ? { condition: action.condition } : {}) } };
    case 'damage':
      return { ...base, option: { ...option, damage: formula, effect: true } };
    case 'heal':
    case 'heal-self':
      return { ...base, option: { ...option, effect: true, heal: formula ?? '1' } };
    // The panel sets how many points of the pool go to the target (poolHealing)
    case 'heal-pool':
      return { ...base, option: { ...option, effect: true, heal: '1' } };
    default:
      return { ...base, option: { ...option, effect: true } };
  }
}

/** The fight's actions of a sheet's features, in the order of the sheet; the ones its content describes come last */
export function sheetFeatureActions(sheet: CharacterSheet, content: RulesContent, locale: string, names: FeatureNames): FeatureAction[] {
  const actions: FeatureAction[] = [];
  for (const feature of sheet.features) {
    const rule = FEATURE_RULES[feature.key];
    if (!rule || (feature.source !== 'class' && feature.source !== 'subclass') || actions.some((entry) => entry.key === feature.key)) continue;
    const entries = feature.source === 'class' ? content.get('class', feature.ref)?.data.features : content.get('subclass', feature.ref)?.data.features;
    const entry = entries?.find((item) => item.key === feature.key);
    if (!entry) continue;
    const name = clip(localize(entry.name, locale), ATTACK_NAME_MAX);
    const use = limitedUseOf(rule, feature.ref, sheet);
    const base = { key: feature.key, name, cost: rule.cost, kind: rule.kind, ...(use ? { use } : {}), ...(rule.kind === 'acts' ? { acts: CUNNING_ACTS } : {}) };
    if (rule.kind === 'acts') {
      actions.push(base);
      continue;
    }
    const option = optionOf(rule, feature.key, name, sheet, content, feature.ref, names);
    if (option) actions.push({ ...base, option });
  }
  for (const action of sheet.traits?.actions ?? []) actions.push(grantAction(action, sheet, locale));
  return actions;
}

/**
 * Play state key of the uses a feature spends. Variants of a class made
 * before the counters existed don't have them: their features act uncounted.
 */
function limitedUseOf(rule: FeatureRule, ref: string, sheet: CharacterSheet): string | null {
  if (rule.use) return typeof sheet.counters[rule.use] === 'number' ? rule.use : null;
  const key = rule.grantUse ? grantUseKey(ref, rule.grantUse) : null;
  return key && sheet.traits?.uses.some((entry) => entry.key === key) ? key : null;
}

/** The healing of a feature on its user: Second Wind 1d10 plus the Fighter level, Wholeness of Body the Martial Arts die plus Wisdom */
function selfHealing(key: string, sheet: CharacterSheet, classRef: string): string | null {
  if (key === 'wholeness-of-body') {
    const die = sheet.counters['martial-arts'];
    const wisdom = sheet.abilities.wis.modifier;
    return typeof die === 'string' ? `${die}${wisdom > 0 ? `+${wisdom}` : wisdom < 0 ? wisdom : ''}` : null;
  }
  return `1d10+${sheet.classes.find((entry) => entry.ref === classRef)?.level ?? 1}`;
}

function optionOf(rule: FeatureRule, key: string, name: string, sheet: CharacterSheet, content: RulesContent, classRef: string, names: FeatureNames): AttackOption | null {
  const cost = { cost: rule.cost };
  if (rule.kind === 'heal-self') {
    const healing = selfHealing(key, sheet, classRef);
    return healing ? { name, toHit: 0, damage: null, effect: true, heal: healing, ...cost } : null;
  }
  // The panel sets how many points of the pool go to the target (poolHealing)
  if (rule.kind === 'heal-pool') return { name, toHit: 0, damage: null, effect: true, heal: '1', ...cost };
  if (rule.kind === 'attack') {
    const unarmed = weaponAttacks(sheet, content).find((attack) => attack.ref === UNARMED_STRIKE);
    if (!unarmed) return null;
    return { name: clip(formatMessage(names.featureAttack, { weapon: names.unarmed, feature: name }), ATTACK_NAME_MAX), toHit: unarmed.attackBonus, damage: unarmed.damage === '0' ? null : unarmed.damage, ...cost };
  }
  return { name, toHit: 0, damage: null, effect: true, ...cost };
}

/** A pool feature's action with the points its user chose (Lay On Hands: as many hit points as the pool gives) */
export const poolHealing = (option: AttackOption, points: number): AttackOption => ({ ...option, heal: String(points) });
