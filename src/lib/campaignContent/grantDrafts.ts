/**
 * Editing homebrew grants in the content wizard (plan
 * 20261215_plan_homebrew_mechanics_and_reserve.md, B, phase M3): which grant
 * types the editor offers, blank grants to start from and the problems that
 * keep a list from being saved. Other grants of a template stay as they are.
 */
import { MIN_TRAIT_OPTIONS, slugify, type TraitChoiceForm } from './optionDrafts';
import type { LocalizedText } from '../srd/content';
import { isDamageDice, type Grant } from '../srd/schema';

/** Grant types the editor offers, in the order of the "Add mechanic" menu */
export const EDITABLE_GRANTS = ['uses', 'roll-mode', 'save-proficiency', 'sense', 'resistance', 'hit-points', 'temp-hit-points', 'save-dc', 'extra-damage', 'spell-slots', 'reroll', 'gift', 'drawback'] as const;
export type EditableGrantType = (typeof EDITABLE_GRANTS)[number];
export type EditableGrant = Extract<Grant, { type: EditableGrantType }>;

export const isEditableGrant = (grant: Grant): grant is EditableGrant => (EDITABLE_GRANTS as readonly string[]).includes(grant.type);

/** A text in the form's language, keeping the other languages */
export const withText = (text: LocalizedText | undefined, lang: string, value: string): LocalizedText => ({ ...(text ?? {}), [lang]: value });

/** A uses key not taken in the list, from the counter's name */
export function usesKey(grants: readonly Grant[], name: string, own?: string): string {
  const taken = new Set(grants.flatMap((grant) => (grant.type === 'uses' && grant.key !== own ? [grant.key] : [])));
  const base = slugify(name) || 'uses';
  let key = base;
  for (let n = 2; taken.has(key); n += 1) key = `${base}-${n}`;
  return key;
}

/**
 * A gift key not taken in the list. It never follows the name: bookings of
 * the gift name the key (phase M6), so a renamed gift isn't owed again.
 */
export function giftKey(grants: readonly Grant[]): string {
  const taken = new Set(grants.flatMap((grant) => (grant.type === 'gift' ? [grant.key] : [])));
  let key = 'gift';
  for (let n = 2; taken.has(key); n += 1) key = `gift-${n}`;
  return key;
}

/** A new grant of a type, with neutral values the DM then changes */
export function blankGrant(type: EditableGrantType, grants: readonly Grant[], lang: string): EditableGrant {
  switch (type) {
    case 'uses':
      return { type, key: usesKey(grants, ''), name: { [lang]: '' }, amount: 1, recharge: 'long' };
    case 'roll-mode':
      return { type, mode: 'advantage', on: 'check' };
    case 'save-proficiency':
      return { type, abilities: [] };
    case 'sense':
      return { type, sense: 'darkvision', range: 60 };
    case 'resistance':
      return { type, damageTypes: [] };
    case 'hit-points':
      return { type, amount: 1 };
    case 'temp-hit-points':
      return { type, amount: 1, rest: 'long' };
    case 'save-dc':
      return { type, name: { [lang]: '' }, ability: 'cha' };
    case 'extra-damage':
      return { type, name: { [lang]: '' }, dice: '1d6', damageType: 'radiant', oncePerTurn: true };
    case 'spell-slots':
      return { type, level: 1, count: 1 };
    case 'gift':
      return { type, key: giftKey(grants), name: { [lang]: '' } };
    case 'reroll':
      // Spends uses of the same list; the first counter until the DM picks another
      return { type, name: { [lang]: '' }, rolls: ['attack', 'check', 'save'], whose: 'own', use: grants.find((grant) => grant.type === 'uses')?.key ?? '', keep: 'new' };
    case 'drawback':
      return { type, text: { [lang]: '' } };
  }
}

export type GrantProblem = 'usesName' | 'saveDcName' | 'damageName' | 'dice' | 'drawbackText' | 'emptyList' | 'scope' | 'useMissing' | 'giftName' | 'giftEmpty' | 'giftItem' | 'rerollName';

/** The first problem of an edited grant list, or null; `lang` is the form's language */
export function grantProblem(grants: readonly Grant[], lang: string): GrantProblem | null {
  const uses = grants.flatMap((grant) => (grant.type === 'uses' ? [grant.key] : []));
  for (const grant of grants) {
    if (grant.type !== 'choice' && grant.at && (grant.at.from ?? 1) > (grant.at.to ?? 20)) return 'scope';
    switch (grant.type) {
      case 'uses':
        if (!grant.name[lang]?.trim()) return 'usesName';
        break;
      case 'drawback':
        if (!grant.text[lang]?.trim()) return 'drawbackText';
        break;
      case 'save-dc':
        if (!grant.name[lang]?.trim()) return 'saveDcName';
        break;
      case 'extra-damage':
        if (!grant.name[lang]?.trim()) return 'damageName';
        if (!isDamageDice(grant.dice)) return 'dice';
        break;
      case 'roll-mode':
        if (grant.on === 'skill' && !grant.skills?.length) return 'emptyList';
        if (grant.on === 'save' && !grant.abilities?.length && !grant.against?.length) return 'emptyList';
        break;
      case 'save-proficiency':
        if (grant.abilities.length === 0) return 'emptyList';
        break;
      case 'resistance':
        if (grant.damageTypes.length === 0) return 'emptyList';
        break;
      case 'temp-hit-points':
        if (grant.use !== undefined && !uses.includes(grant.use)) return 'useMissing';
        break;
      case 'reroll':
        if (!grant.name[lang]?.trim()) return 'rerollName';
        if (grant.rolls.length === 0) return 'emptyList';
        if (!uses.includes(grant.use)) return 'useMissing';
        break;
      case 'gift':
        if (!grant.name[lang]?.trim()) return 'giftName';
        if (grant.items?.some((item) => !item.ref)) return 'giftItem';
        if (!grant.xp && !grant.items?.length && !Object.keys(grant.coins ?? {}).length) return 'giftEmpty';
        break;
      default:
        break;
    }
  }
  return null;
}

/** The first problem of a species trait's options: each needs a name, and their mechanics must be complete */
export function traitChoiceProblem(choice: TraitChoiceForm | undefined, lang: string): GrantProblem | 'optionNames' | null {
  if (!choice) return null;
  if (choice.options.length < MIN_TRAIT_OPTIONS || choice.options.some((option) => !option.name.trim())) return 'optionNames';
  for (const option of choice.options) {
    const problem = grantProblem(option.grants, lang);
    if (problem) return problem;
  }
  return null;
}
