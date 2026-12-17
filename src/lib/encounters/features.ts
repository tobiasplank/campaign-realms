/**
 * Class features a character uses in a fight as a Bonus Action or a Reaction
 * (plan 20261215_plan_session_one_feedback.md, S2): a short table of SRD
 * 5.2.1 features whose use the encounter can record. Shown, not enforced,
 * like the rest of the action economy (G5); the numbers come from the sheet
 * (Second Wind: 1d10 plus the Fighter level, Martial Arts: the sheet's
 * Unarmed Strike). Features the table doesn't know stay on the sheet.
 */
import { UNARMED_STRIKE, weaponAttacks } from '../play/attacks';
import type { ActAction } from '../play/standardActions';
import type { RulesContent } from '../rules/srd521/content';
import type { CharacterSheet } from '../rules/srd521/types';
import { localize } from '../srd/content';
import { formatMessage } from '../ui/format';
import { clip } from '../validate';
import { ATTACK_NAME_MAX, type AttackOption, type ExtraCost } from './events';

/**
 * How a feature acts: on the user alone (`self`), on a creature the user
 * picks (`target`), as healing of the user (`heal-self`), as standard
 * actions taken as a Bonus Action (`acts`) or as an attack (`attack`)
 */
export type FeatureKind = 'self' | 'target' | 'heal-self' | 'acts' | 'attack';

interface FeatureRule {
  cost: ExtraCost;
  kind: FeatureKind;
  /** The class counter one use spends */
  use?: string;
}

/** SRD 5.2.1 class features by key (Rules: the class tables and feature texts) */
export const FEATURE_RULES: Readonly<Record<string, FeatureRule>> = {
  rage: { cost: 'bonus', kind: 'self', use: 'rages' },
  'second-wind': { cost: 'bonus', kind: 'heal-self', use: 'second-wind' },
  'bardic-inspiration': { cost: 'bonus', kind: 'target' },
  'cunning-action': { cost: 'bonus', kind: 'acts' },
  'steady-aim': { cost: 'bonus', kind: 'self' },
  'natures-veil': { cost: 'bonus', kind: 'self' },
  'wild-shape': { cost: 'bonus', kind: 'self', use: 'wild-shape' },
  'innate-sorcery': { cost: 'bonus', kind: 'self' },
  'martial-arts': { cost: 'bonus', kind: 'attack' },
  'uncanny-dodge': { cost: 'reaction', kind: 'self' },
  'deflect-attacks': { cost: 'reaction', kind: 'self' },
};

/** Standard actions Cunning Action allows as a Bonus Action */
export const CUNNING_ACTS: readonly ActAction[] = ['dash', 'disengage', 'hide'];

export interface FeatureAction {
  key: string;
  name: string;
  cost: ExtraCost;
  kind: FeatureKind;
  use?: string;
  /** What the feature sends (all kinds but `acts`); its `cost` is the feature's */
  option?: AttackOption;
}

/** Texts the options need: the Unarmed Strike's name and the template of a feature's attack ("{weapon} ({feature})") */
export interface FeatureNames {
  unarmed: string;
  featureAttack: string;
}

/** The fight's actions of a sheet's class features, in the order of the sheet */
export function sheetFeatureActions(sheet: CharacterSheet, content: RulesContent, locale: string, names: FeatureNames): FeatureAction[] {
  const actions: FeatureAction[] = [];
  for (const feature of sheet.features) {
    const rule = FEATURE_RULES[feature.key];
    if (!rule || (feature.source !== 'class' && feature.source !== 'subclass') || actions.some((entry) => entry.key === feature.key)) continue;
    const entries = feature.source === 'class' ? content.get('class', feature.ref)?.data.features : content.get('subclass', feature.ref)?.data.features;
    const entry = entries?.find((item) => item.key === feature.key);
    if (!entry) continue;
    const name = clip(localize(entry.name, locale), ATTACK_NAME_MAX);
    const base = { key: feature.key, name, cost: rule.cost, kind: rule.kind, ...(rule.use ? { use: rule.use } : {}) };
    if (rule.kind === 'acts') {
      actions.push(base);
      continue;
    }
    const option = optionOf(rule, name, sheet, content, feature.ref, names);
    if (option) actions.push({ ...base, option });
  }
  return actions;
}

function optionOf(rule: FeatureRule, name: string, sheet: CharacterSheet, content: RulesContent, classRef: string, names: FeatureNames): AttackOption | null {
  const cost = { cost: rule.cost };
  if (rule.kind === 'heal-self') {
    // Second Wind: 1d10 plus the Fighter level
    const level = sheet.classes.find((entry) => entry.ref === classRef)?.level ?? 1;
    return { name, toHit: 0, damage: null, effect: true, heal: `1d10+${level}`, ...cost };
  }
  if (rule.kind === 'attack') {
    const unarmed = weaponAttacks(sheet, content).find((attack) => attack.ref === UNARMED_STRIKE);
    if (!unarmed) return null;
    return { name: clip(formatMessage(names.featureAttack, { weapon: names.unarmed, feature: name }), ATTACK_NAME_MAX), toHit: unarmed.attackBonus, damage: unarmed.damage === '0' ? null : unarmed.damage, ...cost };
  }
  return { name, toHit: 0, damage: null, effect: true, ...cost };
}
