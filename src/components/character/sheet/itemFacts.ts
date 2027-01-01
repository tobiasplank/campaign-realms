/**
 * What the details of an item say in short lines (kind, grip, use, weight,
 * price, ...), for the inventory, the party chest and what NPCs carry (plan
 * 20261221_plan_next_stage/06_text_items.md).
 */
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/items';
import '../../../i18n/parts/wearers';
import type { CurrencyBook } from '../../../lib/campaign/currency';
import { copperToCoins } from '../../../lib/campaign/inventory';
import { pieceCost } from '../../../lib/items/bundles';
import { itemWeight } from '../../../lib/items/load';
import { itemUse } from '../../../lib/items/use';
import { localDice } from '../../../lib/play/dice';
import { handednessOf } from '../../../lib/play/equipment';
import { formatMessage } from '../../../lib/ui/format';
import { formatMeasure } from '../../../lib/ui/units';
import { formatPurse } from '../../campaign/currency/labels';
import type { WeaponAttack } from '../../../lib/play/attacks';
import { weaponFacts } from '../../content/valueFacts';
import type { RulesLabels } from '../labels';
import { wearersLine } from '../wearer';

interface FactsOptions {
  /** How much the holder has, as text */
  held?: string | null;
  /** Name of the condition (house rule) */
  condition?: string | null;
  /** Durability per stage (house rule) */
  durability?: number | null;
  /** Weapons a character holds: its attack with it, so the damage carries its modifiers */
  attack?: WeaponAttack;
  labels: RulesLabels;
  book: CurrencyBook;
  dictionary: TranslationDictionary;
  lang: string;
}

export function itemFacts(rules: NonNullable<Parameters<typeof itemUse>[0]>, { held, condition, durability, attack, labels, book, dictionary, lang }: FactsOptions): [string, string][] {
  const e = dictionary.characters.equipment;
  const use = itemUse(rules);
  const facts: [string, string][] = [[e.facts.kind, e.kinds[use.category ?? 'gear']]];
  const handed = handednessOf(rules);
  if (handed) facts.push([e.facts.grip, e.handed[handed]]);
  if (rules.data.weapon) facts.push(...weaponFacts(rules.data.weapon, dictionary, lang, attack));
  if (use.slots?.length) facts.push([e.facts.slots, [...new Set(use.slots.map((slot) => e.slots[slot]))].join(', ')]);
  if (rules.data.wearers) facts.push([dictionary.wearers.fact, wearersLine(rules.data.wearers, dictionary, lang)]);
  if (use.consume) facts.push([e.facts.use, e.verbs[use.consume.verb] + (use.consume.heal ? ` · ${formatMessage(e.heals, { dice: localDice(use.consume.heal, dictionary.characters.rolls) })}` : '')]);
  if (use.light) facts.push([e.facts.light, use.light.fuel ? formatMessage(e.facts.burns, { hours: use.light.hours, fuel: labels.entry('item', use.light.fuel) }) : formatMessage(e.facts.hours, { hours: use.light.hours })]);
  if (use.container) facts.push([e.facts.capacity, formatMeasure(use.container.capacity, 'pound', lang)]);
  // Magic items do what their text says
  if (!rules.data.magic && !use.slots?.length && !use.consume && !use.container && !use.fuelFor && use.category === 'gear') facts.push([e.facts.use, e.facts.roleplay]);
  if (itemWeight(rules) > 0) facts.push([e.facts.weight, formatMeasure(itemWeight(rules), 'pound', lang)]);
  if (held) facts.push([e.facts.held, held]);
  const cost = pieceCost(rules);
  if (cost !== undefined) facts.push([e.facts.price, formatPurse(copperToCoins(cost, book), book, dictionary.currencies, lang)]);
  if (condition) facts.push([dictionary.itemConditions.conditionHouseRule, condition]);
  if (durability) facts.push([e.facts.durability, formatMessage(e.facts.durabilityPerStage, { total: durability })]);
  return facts;
}
