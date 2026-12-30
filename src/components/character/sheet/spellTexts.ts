/** What a spell does in short form, for its card, its details and the filters: area, damage or healing, what a level adds */
import '../../../i18n/parts/characters';
import '../../../i18n/parts/vocabulary';
import '../../../i18n/parts/spellbook';
import type { TranslationDictionary } from '../../../i18n/en';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import { withModifier, type SpellAtLevel, type SpellFacts } from '../../../lib/rules/srd521/spellFacts';
import { formatMessage } from '../../../lib/ui/format';
import { localDice } from '../../../lib/play/dice';
import { factsOfSpell } from '../../content/valueFacts';
import { formatMeasure } from '../../../lib/ui/units';

type Labels = TranslationDictionary['spellbook'];

/** Facts of a spell from its stored facts, its English text or what the server read from it (cached per reference, which names the revision) */
const factsCache = new Map<string, SpellFacts>();
export function factsOf(content: RulesContent, ref: string): SpellFacts {
  const cached = factsCache.get(ref);
  if (cached) return cached;
  const facts = factsOfSpell(content.get('spell', ref));
  factsCache.set(ref, facts);
  return facts;
}

/** "20 ft." or "6 m" */
function distance(feet: number, locale: string): string {
  return formatMeasure(feet, 'foot', locale, 1);
}

export function areaText(area: SpellFacts['area'], t: Labels, locale: string): string | null {
  if (!area) return null;
  const size = distance(area.size, locale);
  if (area.shape === 'line' && area.width) return formatMessage(t.area.lineWide, { size, width: distance(area.width, locale) });
  return formatMessage(t.area[area.shape], { size });
}

/** Damage or healing in short form: "8d6 Fire", "2d8 + 3 HP" */
export function effectText(at: SpellAtLevel, facts: SpellFacts, dictionary: TranslationDictionary, healMod: number): string | null {
  const t = dictionary.spellbook.card;
  const rolls = dictionary.characters.rolls;
  const types = dictionary.vocabulary.damageTypes;
  if (at.damage.length > 0) {
    const each = at.damage.map((entry) => [localDice(withModifier(entry, healMod), rolls), entry.type ? types[entry.type] : null].filter(Boolean).join(' ')).join(' + ');
    return at.shots ? formatMessage(dictionary.vocabulary.values.times, { count: at.shots, damage: each }) : each;
  }
  if (at.heal) return at.heal.modifier ? formatMessage(t.healMod, { dice: localDice(at.heal.dice, rolls), mod: healMod }) : formatMessage(t.heal, { dice: localDice(at.heal.dice, rolls) });
  if (facts.conditions.length > 0) return facts.conditions.map((condition) => dictionary.vocabulary.conditions[condition]).join(', ');
  return null;
}

/** What a level adds besides damage and healing: more targets, a bigger area, Hit Points */
export function extrasOf(at: SpellAtLevel, t: Labels, locale: string): string[] {
  const extras: string[] = [];
  // Darts and rays are counted with their damage
  if (at.more && at.more.count > 0 && !at.shots) extras.push(formatMessage(t.card.more[at.more.noun], { count: at.more.count }));
  if (at.bonus) extras.push(formatMessage(t.card.bonus[at.bonus.target], { amount: at.bonus.amount }));
  if (at.text) extras.push(t.card.higherText);
  void locale;
  return extras;
}
