/**
 * Damage and range of a weapon and what a spell does, as short lines for
 * their details: the inventory, the party chest, the library and mentions
 * show the same. Distances follow the unit system in force on the page.
 */
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/vocabulary';
import { formatModifier, localDice } from '../../lib/play/dice';
import type { ContentEntry } from '../../lib/rules/srd521/types';
import { spellAt, spellFacts, withModifier, type SpellDamage, type SpellFacts } from '../../lib/rules/srd521/spellFacts';
import type { DamageType, ItemData } from '../../lib/srd/schema';
import { entryTextFacts } from '../../lib/srd/spellFactsWire';
import { formatMessage } from '../../lib/ui/format';
import { formatMeasure } from '../../lib/ui/units';

type Fact = [label: string, value: string];

const typed = (dice: string, type: DamageType | undefined, { vocabulary, statBlock }: TranslationDictionary) =>
  [localDice(dice, { dieSymbol: statBlock.die }), type && vocabulary.damageTypes[type]].filter(Boolean).join(' ');

/** Damage, two-handed damage and range; `rolled`: what a character rolls with it, modifiers included. Without `lang` the language of the page */
export function weaponFacts(weapon: NonNullable<ItemData['weapon']>, dictionary: TranslationDictionary, lang?: string, rolled?: { damage: string; versatile: string | null }): Fact[] {
  const t = dictionary.vocabulary.values;
  const versatile = rolled ? rolled.versatile : weapon.versatileDice;
  const [normal, long] = (weapon.distance ?? []).map((feet) => formatMeasure(feet, 'foot', lang));
  return [
    [t.damage, typed(rolled?.damage ?? weapon.damage.dice, weapon.damage.type, dictionary)],
    ...(versatile ? [[t.versatile, typed(versatile, weapon.damage.type, dictionary)] satisfies Fact] : []),
    [t.range, normal && long ? formatMessage(t.rangeValue, { normal, long }) : t.melee],
  ];
}

/** The numbers of a spell from its stored facts, its English text or what the server read from it */
export function factsOfSpell(spell: Pick<ContentEntry<'spell'>, 'ref' | 'description' | 'data' | 'textFacts'> | null): SpellFacts {
  const description = spell?.description;
  return spellFacts(description?.en ?? Object.values(description ?? {})[0], spell?.data.facts, entryTextFacts(spell));
}

/** Damage or healing of a spell at its own level; `caster` adds what is known of who casts it */
export function spellEffectFacts(spell: Pick<ContentEntry<'spell'>, 'ref' | 'description' | 'data' | 'textFacts'>, dictionary: TranslationDictionary, caster?: { level: number; modifier: number | null }): Fact[] {
  const t = dictionary.vocabulary.values;
  const { level } = spell.data;
  const { damage, heal, shots } = spellAt(factsOfSpell(spell), level, level, caster?.level ?? 1);
  const modifier = caster?.modifier ?? null;
  const damageOf = (entry: SpellDamage) => {
    if (modifier !== null) return typed(withModifier(entry, modifier), entry.type, dictionary);
    const dice = typed(entry.dice, entry.type, dictionary);
    return entry.modifier ? formatMessage(t.withModifier, { dice }) : dice;
  };
  const each = damage.map(damageOf).join(' + ');
  const facts: Fact[] = each ? [[t.damage, shots ? formatMessage(t.times, { count: shots, damage: each }) : each]] : [];
  if (heal) {
    const dice = typed(heal.dice, undefined, dictionary);
    facts.push([t.healing, !heal.modifier ? dice : modifier === null ? formatMessage(t.withModifier, { dice }) : dice + (modifier === 0 ? '' : ` ${modifier < 0 ? '-' : '+'} ${Math.abs(modifier)}`)]);
  }
  return facts;
}
