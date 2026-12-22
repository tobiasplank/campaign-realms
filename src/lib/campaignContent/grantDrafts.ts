/**
 * Editing homebrew grants in the content wizard (plan
 * 20261215_plan_homebrew_mechanics_and_reserve.md, B, phase M3): which grant
 * types the editor offers, blank grants to start from and the problems that
 * keep a list from being saved. Other grants of a template stay as they are.
 */
import { MIN_TRAIT_OPTIONS, slugify, type TraitChoiceForm } from './optionDrafts';
import type { LocalizedText } from '../srd/content';
import { inScope } from '../rules/srd521/choices';
import { giftLevels } from '../rules/srd521/gifts';
import { proficiencyBonus } from '../rules/srd521/proficiency';
import { GRANT_ACTION_ROLLS, GRANT_ACTS, isDamageDice, type Ability, type ActionGrant, type Amount, type Grant, type GrantActionKind, type LevelScope } from '../srd/schema';

/** Grant types the editor offers, in the order of the "Add mechanic" menu */
export const EDITABLE_GRANTS = ['uses', 'action', 'roll-mode', 'save-proficiency', 'sense', 'resistance', 'hit-points', 'temp-hit-points', 'save-dc', 'extra-damage', 'spell-slots', 'reroll', 'gift', 'ability-bonus', 'drawback'] as const;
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
    case 'action':
      return { type, name: { [lang]: '' }, cost: 'action', does: 'self' };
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
    case 'ability-bonus':
      return { type, abilities: {} };
    case 'drawback':
      return { type, text: { [lang]: '' } };
  }
}

/** An action turned into another kind: what the new kind doesn't know goes, what it needs starts with a neutral value */
export function withActionKind(grant: ActionGrant & { at?: LevelScope }, does: GrantActionKind): ActionGrant & { at?: LevelScope } {
  const { type, name, use, counter, spend, dice, higher, bonus, damageType, at } = grant;
  const heals = does === 'heal' || does === 'heal-self';
  const rolls = GRANT_ACTION_ROLLS.includes(does);
  return {
    type,
    name,
    cost: does === 'acts' && grant.cost === 'reaction' ? 'bonus' : grant.cost,
    does,
    ...(use !== undefined ? { use } : {}),
    ...(counter !== undefined ? { counter } : {}),
    ...(spend !== undefined && does !== 'heal-pool' ? { spend } : {}),
    ...(rolls && (dice !== undefined || bonus === undefined) ? { dice: dice ?? '1d6' } : {}),
    ...(rolls && dice !== undefined && higher ? { higher } : {}),
    ...(rolls && bonus !== undefined ? { bonus } : {}),
    ...(rolls && !heals && damageType ? { damageType } : {}),
    ...(does === 'save' ? { save: grant.save ?? { ability: 'dex', dc: 'con', half: true }, ...(grant.condition ? { condition: grant.condition } : {}) } : {}),
    ...(does === 'attack' ? { attack: grant.attack ?? { ability: 'str' } } : {}),
    ...(does === 'acts' ? { acts: grant.acts ?? [GRANT_ACTS[0]] } : {}),
    ...(at ? { at } : {}),
  };
}

export type GrantProblem = 'actionName' | 'actionDice' | 'actionNumber' | 'actionUse' | 'usesName' | 'saveDcName' | 'damageName' | 'dice' | 'drawbackText' | 'emptyList' | 'scope' | 'useMissing' | 'giftName' | 'giftEmpty' | 'giftItem' | 'rerollName';

/** The first problem of an edited grant list, or null; `lang` is the form's language */
export function grantProblem(grants: readonly Grant[], lang: string): GrantProblem | null {
  const uses = grants.flatMap((grant) => (grant.type === 'uses' ? [grant.key] : []));
  for (const grant of grants) {
    if (grant.type !== 'choice' && grant.at && (grant.at.from ?? 1) > (grant.at.to ?? 20)) return 'scope';
    switch (grant.type) {
      case 'uses':
        if (!grant.name[lang]?.trim()) return 'usesName';
        break;
      case 'action':
        if (!grant.name[lang]?.trim()) return 'actionName';
        if ((grant.dice !== undefined && !isDamageDice(grant.dice)) || grant.higher?.some((step) => !isDamageDice(step.dice))) return 'actionDice';
        if (['heal', 'heal-self', 'damage'].includes(grant.does) && grant.dice === undefined && grant.bonus === undefined) return 'actionNumber';
        if ((grant.use !== undefined && !uses.includes(grant.use)) || (grant.does === 'heal-pool' && grant.use === undefined && grant.counter === undefined)) return 'actionUse';
        if (grant.acts?.length === 0) return 'emptyList';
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
      case 'ability-bonus':
        if (Object.keys(grant.abilities).length === 0) return 'emptyList';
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

/**
 * A number at a level: `value`, plus the modifier of `ability` (at least
 * `minimum`) when the amount depends on the character's scores
 */
export interface PreviewAmount {
  value: number;
  ability?: Ability;
  minimum?: number;
}

/** What one grant gives at a level (preview by level, M3 open point) */
export interface GrantPreview {
  /** Position in the list */
  index: number;
  grant: Grant;
  /** The grant's level range includes the level */
  active: boolean;
  /** Uses, hit points, temporary hit points as they come out at the level */
  amount?: PreviewAmount;
  /** Gifts: the character receives this gift on reaching the level */
  giftNow?: boolean;
}

function previewAmount(amount: Amount, level: number, base = 0): PreviewAmount {
  if (typeof amount === 'number') return { value: base + amount };
  if (amount === 'proficiency') return { value: base + proficiencyBonus(level) };
  if ('perLevel' in amount) return { value: base + amount.perLevel * level };
  return { value: base, ability: amount.ability, minimum: amount.minimum ?? 1 };
}

/** Every grant of a list at a character level (1 to 20), in list order; choices are left out */
export function grantPreview(grants: readonly Grant[], level: number): GrantPreview[] {
  return grants.flatMap((grant, index): GrantPreview[] => {
    if (grant.type === 'choice') return [];
    const active = inScope(grant.at, level);
    const entry: GrantPreview = { index, grant, active };
    if (!active) return [entry];
    if (grant.type === 'uses' || grant.type === 'temp-hit-points') entry.amount = previewAmount(grant.amount, level);
    if (grant.type === 'hit-points') entry.amount = grant.perLevel !== undefined ? { value: grant.perLevel * level } : grant.amount !== undefined ? previewAmount(grant.amount, level) : { value: 0 };
    if (grant.type === 'gift') entry.giftNow = giftLevels(grant, level).includes(level);
    return [entry];
  });
}
