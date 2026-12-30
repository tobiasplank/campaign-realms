/**
 * What a weapon can do: its mastery and properties explained, for the
 * weapon details of the character sheet and of the fight (plan
 * 20261229_plan_fight_field.md). Loaded when the first details open.
 */
import { useMemo } from 'react';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/characters';
import '../../i18n/parts/encounters';
import '../../i18n/parts/terms';
import '../../i18n/parts/vocabulary';
import '../../i18n/parts/sheetInfo';
import { weaponFacts } from '../../lib/encounters/weaponFacts';
import type { RulesContent } from '../../lib/rules/srd521/content';
import type { CharacterSheet } from '../../lib/rules/srd521/types';
import { termName, type TermId } from '../../lib/terms/terms';
import TermExplain from './TermExplain';
import styles from '../../styles/terms.late.css?url';

export { styles };

interface WeaponTermsProps {
  /** Reference of the weapon */
  weapon: string;
  sheet: CharacterSheet;
  content: RulesContent;
  dictionary: TranslationDictionary;
  locale: string;
}

/** Words whose "For you" says more than that this weapon has the property */
const WITH_VALUES: readonly TermId[] = ['finesse', 'ranged', 'range', 'ammunition', 'versatile'];

export default function WeaponTerms({ weapon, sheet, content, dictionary, locale }: WeaponTermsProps) {
  const weapons = useMemo(
    () => [...weaponFacts(sheet, content, locale, dictionary.characters.play.unarmedStrike, dictionary.encounters.attack.offHandName).values()],
    [sheet, content, locale, dictionary],
  );
  const facts = weapons.find((entry) => entry.attack.ref === weapon);
  if (!facts) return null;
  const { mastery, properties, ranged, attack } = facts;
  const texts = dictionary.sheetInfo.weapon;
  const learned = mastery !== null && attack.mastery === mastery;
  const ids: TermId[] = [...(ranged ? (['ranged'] as const) : []), ...(attack.distance ? (['range'] as const) : []), ...properties];
  // "For you" speaks about this weapon alone; the extra attack of Light weapons follows from both of them
  const alone = { sheet, content, weapons: weapons.filter((entry) => entry.attack.ref === weapon) };
  return (
    <div className="space-y-4">
      {mastery && (
        <section className="space-y-1">
          <h4 className="font-serif text-base font-semibold text-heading">
            {termName(mastery, dictionary)} <span className="font-sans text-xs font-normal text-fg-secondary">· {texts.mastery}</span>
          </h4>
          <TermExplain id={mastery} dictionary={dictionary} locale={locale} own={learned && mastery !== 'nick' ? null : alone} />
          {learned && <p className="text-xs text-accent">{texts.masteryKnown}</p>}
        </section>
      )}
      {ids.map((id) => (
        <section key={id} className="space-y-1">
          <h4 className="font-serif text-base font-semibold text-heading">{termName(id, dictionary)}</h4>
          <TermExplain id={id} dictionary={dictionary} locale={locale} own={id === 'light' ? { sheet, content, weapons } : WITH_VALUES.includes(id) ? alone : null} />
        </section>
      ))}
    </div>
  );
}
