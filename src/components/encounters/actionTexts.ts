/**
 * Words and symbols of actions in a running fight (phase P6c, E5; split from
 * EncounterAttacks.tsx): what an attack, a spell or a stat block action does,
 * in one line, and how a spell is cast.
 */
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/characters';
import '../../i18n/parts/encounters';
import '../../i18n/parts/vocabulary';
import type { SpellAction } from '../../lib/encounters/spellActions';
import { actionKind, type AttackOption } from '../../lib/encounters/events';
import { localDice } from '../../lib/play/dice';
import type { CastOption } from '../../lib/play/spellbook';
import { formatMessage } from '../../lib/ui/format';
import type { IconName } from '../base/Icon';

export const signed = (value: number) => (value >= 0 ? `+${value}` : String(value));

/** The symbol of an action: weapon attack, save, healing, other effect */
export const iconOf = (item: AttackOption): IconName => {
  const kindOf = actionKind(item);
  if (kindOf === 'save') return 'shield-alert';
  if (kindOf === 'effect') return item.heal ? 'heart' : item.damage ? 'zap' : 'sparkles';
  return item.ranged ? 'ranged-weapon' : 'slot-weapon';
};

export function actionTexts(dictionary: TranslationDictionary) {
  const t = dictionary.encounters.attack;
  const { economy } = t;
  const abilities = dictionary.rules.abilities;
  const card = dictionary.characters.spellbook.card;
  const masteryName = (item: AttackOption) => (item.mastery ? dictionary.vocabulary.masteries[item.mastery] : null);
  const values = (item: AttackOption): string => {
    const kindOf = actionKind(item);
    const damage = item.damage ? localDice(item.damage, dictionary.characters.rolls) : null;
    if (kindOf === 'attack') return damage ? `${signed(item.toHit)} · ${damage}` : signed(item.toHit);
    if (kindOf === 'save' && item.save) {
      const save = formatMessage(t.saveDc, { ability: abilities[item.save.ability], dc: item.save.dc });
      return [save, damage, item.save.half ? t.halfOnSuccess : null].filter(Boolean).join(' · ');
    }
    if (item.heal) return formatMessage(t.heals, { dice: localDice(item.heal, dictionary.characters.rolls) });
    return damage ? formatMessage(t.autoDamage, { dice: damage }) : t.noRoll;
  };
  /** `withCost` false on the cards, whose section already names the cost (S2) */
  const summary = (item: AttackOption, withCost = true): string => {
    const name = masteryName(item);
    return [withCost && item.cost ? economy[item.cost] : null, values(item), name ? formatMessage(t.mastery, { name }) : null].filter(Boolean).join(' · ');
  };
  const castLabel = (entry: CastOption, spell: SpellAction | undefined): string => {
    const left = 'left' in entry ? formatMessage(card.optionLeft, { left: entry.left }) : null;
    const item = (ref: string) => spell?.itemNames.get(ref) ?? '';
    const label =
      entry.kind === 'slot'
        ? formatMessage(card.optionSlot, { level: entry.level })
        : entry.kind === 'pact'
          ? formatMessage(card.optionPact, { level: entry.level })
          : entry.kind === 'at-will'
            ? formatMessage(card.optionAtWill, { item: item(entry.item) })
            : entry.kind === 'item'
              ? formatMessage(card.optionItem, { item: item(entry.item), cost: entry.cost })
              : card.optionFree;
    return left ? `${label} · ${left}` : label;
  };

  return { masteryName, summary, values, castLabel };
}
