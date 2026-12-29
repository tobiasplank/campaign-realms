/**
 * What a word of a fight means for one character ("For you", plan
 * 20261229_plan_fight_field.md): their weapons, values and what is left,
 * from the same functions that compute the fight's numbers. Pure.
 */
import type { TranslationDictionary } from '../../i18n/en';
import type { FeatureAction } from '../encounters/features';
import type { SpellAction } from '../encounters/spellActions';
import type { WeaponFacts } from '../encounters/weaponFacts';
import { secondAttackCost } from '../play/attacks';
import { formatModifier, localDice } from '../play/dice';
import { sneakOf } from '../play/sneakAttack';
import type { CharacterPlayState, PlayLimits } from '../play/state';
import type { RulesContent } from '../rules/srd521/content';
import type { CharacterSheet } from '../rules/srd521/types';
import { ABILITIES } from '../srd/schema';
import { formatMessage } from '../ui/format';
import { formatMeasure } from '../ui/units';
import type { TermId } from './terms';

export interface OwnTermInput {
  dictionary: Pick<TranslationDictionary, 'terms' | 'rules' | 'characters'>;
  locale: string;
  sheet: CharacterSheet;
  content: RulesContent;
  /** The character's attacks, the extra ones of Light weapons included (`weaponFacts`) */
  weapons: readonly WeaponFacts[];
  spells?: readonly SpellAction[];
  features?: readonly FeatureAction[];
  /** The character's slots and uses, where the reader may see them */
  play?: { state: CharacterPlayState; limits: PlayLimits };
  /** The spell the character concentrates on now, when it is known */
  concentration?: string | null;
}

/** The sentence after "For you:", or null where the word says nothing about a character */
export function ownTerm(id: TermId, input: OwnTermInput): string | null {
  const { dictionary, locale, sheet, content, weapons, spells = [], features = [], play } = input;
  const own = dictionary.terms.own;
  const join = (words: readonly string[]) => new Intl.ListFormat(locale, { type: 'conjunction' }).format(words);
  const names = (list: readonly WeaponFacts[]) => join([...new Set(list.map((entry) => entry.weapon))]);
  const dice = (formula: string) => localDice(formula, dictionary.characters.rolls);
  const feet = (value: number) => formatMeasure(value, 'foot', locale);
  const main = weapons.filter((entry) => !entry.second);
  const withProperty = main.filter((entry) => entry.properties.some((property) => property === id));
  const modifier = (ability: 'str' | 'dex') => sheet.abilities[ability].modifier;
  const listed = (words: readonly string[]) => (words.length > 0 ? formatMessage(own.list, { names: join(words) }) : own.nothing);
  const costing = (cost: 'bonus' | 'reaction') => [
    ...features.filter((feature) => feature.cost === cost).map((feature) => feature.name),
    ...spells.filter((spell) => !spell.longCast && spell.at(spell.entry.level).cost === cost).map((spell) => spell.name),
  ];

  switch (id) {
    case 'finesse': {
      const ability = modifier('dex') >= modifier('str') ? 'dex' : 'str';
      return withProperty.length === 0 ? own.none : formatMessage(own.finesse, { weapons: names(withProperty), ability: dictionary.rules.abilities[ability], value: formatModifier(modifier(ability)) });
    }
    case 'ranged': {
      const ranged = main.filter((entry) => entry.ranged);
      return ranged.length === 0 ? own.none : formatMessage(own.ranged, { weapons: names(ranged), value: formatModifier(modifier('dex')) });
    }
    case 'range': {
      const far = main.flatMap(({ weapon, attack }) => (attack.distance ? [formatMessage(own.distance, { weapon, normal: feet(attack.distance[0]), long: feet(attack.distance[1]) })] : []));
      return far.length === 0 ? own.none : listed(far);
    }
    case 'ammunition': {
      const carried = sheet.carried ?? sheet.equipment.items;
      const left = withProperty.flatMap(({ weapon, attack }) => {
        const slug = content.get('item', attack.ref)?.data.weapon?.ammunition;
        const ammo = slug ? content.resolve('item', slug) : null;
        return ammo ? [formatMessage(own.ammunition, { weapon, count: carried.filter((line) => line.item === ammo).reduce((sum, line) => sum + line.quantity, 0) })] : [];
      });
      return left.length === 0 ? own.none : listed(left);
    }
    case 'versatile': {
      const both = withProperty.flatMap(({ weapon, attack }) => (attack.versatile ? [formatMessage(own.versatile, { weapon, one: dice(attack.damage), both: dice(attack.versatile) })] : []));
      return both.length === 0 ? own.none : listed(both);
    }
    case 'light': {
      if (withProperty.length === 0) return own.none;
      const seconds = weapons.filter((entry) => entry.second);
      // With Nick the extra attack is part of the Attack action: that weapon is the one to use
      const second = seconds.find((entry) => !secondAttackCost(entry.attack)) ?? seconds[0];
      if (!second) return formatMessage(own.lightOne, { weapons: names(withProperty) });
      return formatMessage(secondAttackCost(second.attack) ? own.lightBonus : own.lightAction, { weapons: names(withProperty), weapon: second.weapon, damage: dice(second.attack.offHand ?? '0') });
    }
    case 'heavy':
    case 'loading':
    case 'reach':
    case 'thrown':
    case 'two-handed':
      return withProperty.length === 0 ? own.none : formatMessage(own.weapons, { weapons: names(withProperty) });
    case 'cleave':
    case 'graze':
    case 'nick':
    case 'push':
    case 'sap':
    case 'slow':
    case 'topple':
    case 'vex': {
      const learned = main.filter((entry) => entry.attack.mastery === id);
      const able = learned.length > 0 ? learned : main.filter((entry) => entry.mastery === id);
      if (able.length === 0) return own.none;
      const text = learned.length > 0 ? (id === 'nick' ? own.nickLearned : own.learned) : id === 'nick' ? own.nickLearnable : own.learnable;
      return formatMessage(text, { weapons: names(able) });
    }
    case 'save':
      return formatMessage(own.saves, { values: ABILITIES.map((ability) => `${dictionary.rules.abilities[ability]} ${formatModifier(sheet.abilities[ability].save)}`).join(', ') });
    case 'ac':
      return formatMessage(own.value, { value: sheet.armorClass.value });
    case 'proficiency':
      return formatMessage(own.counted, { value: formatModifier(sheet.proficiencyBonus) });
    case 'bonus':
    case 'reaction':
      return listed(costing(id));
    case 'opportunity': {
      const melee = main.find((entry) => !entry.ranged);
      return melee ? formatMessage(own.opportunity, { weapon: melee.weapon, hit: formatModifier(melee.attack.attackBonus), damage: dice(melee.attack.damage) }) : own.nothing;
    }
    case 'sneak': {
      const sneak = sneakOf(sheet, content);
      const able = main.filter((entry) => entry.ranged || entry.properties.includes('finesse'));
      return !sneak ? null : able.length === 0 ? own.none : formatMessage(own.sneak, { dice: dice(sneak.dice), weapons: names(able) });
    }
    case 'cantrip':
      return listed(spells.filter((spell) => spell.entry.level === 0).map((spell) => spell.name));
    case 'slots': {
      if (!play) return null;
      const { state, limits } = play;
      const slots = limits.slots.flatMap((max, index) => (max > 0 ? [formatMessage(own.slot, { level: index + 1, left: Math.max(0, max - (state.spentSlots[index] ?? 0)), max })] : []));
      return listed([...slots, ...(limits.pact ? [formatMessage(own.slot, { level: limits.pact.level, left: Math.max(0, limits.pact.count - state.spentPact), max: limits.pact.count })] : [])]);
    }
    case 'concentration':
      return input.concentration ? formatMessage(own.concentration, { spell: input.concentration }) : null;
    default:
      return null;
  }
}
