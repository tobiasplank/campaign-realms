/**
 * StatBlock: read-only stat block of an SRD monster or a campaign creature
 * (MonsterData, src/lib/srd/schema.ts). Labels come from the i18n
 * dictionary, rules texts from the content in the user's language (with
 * English as fallback), rendered by RulesText.
 */
import { abilityModifier } from '../../lib/rules/srd521/abilities';
import SrdNotice from './SrdNotice';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/characters';
import '../../i18n/parts/vocabulary';
import type { LocalizedText } from '../../lib/srd/content';
import { ABILITIES, MONSTER_SECTIONS, type MonsterData } from '../../lib/srd/schema';
import RulesText from '../base/RulesText';
import Tag from '../base/Tag';
import FactRows from './FactRows';
import { blockText, signed, statBlockLines } from './statBlockLines';

interface StatBlockProps {
  name: LocalizedText;
  data: MonsterData;
  locale: string;
  dictionary: TranslationDictionary;
  className?: string;
  /** The window or panel around it already says the name */
  hideName?: boolean;
  /** An SRD stat block: shows the CC-BY notice, with the adaptation note when a platform admin changed it (audit WP-07) */
  srd?: { modified?: boolean };
}

export default function StatBlock({ name, data, locale, dictionary, className, hideName = false, srd }: StatBlockProps) {
  const t = dictionary.statBlock;
  const text = (value: LocalizedText) => blockText(value, locale);
  const { vitals, details, challenge } = statBlockLines(data, locale, dictionary);

  return (
    <article className={`@container space-y-5 ${className ?? ''}`}>
      <header className="space-y-1">
        {!hideName && <h3 className="font-serif text-2xl font-medium">{text(name)}</h3>}
        {data.edition === '5.1' && <Tag>{dictionary.srdEntry.edition51}</Tag>}
        <p className="text-xs italic text-fg-secondary">{text(data.typeLine)}</p>
      </header>

      <dl className="realm-surface grid grid-cols-2 gap-x-4 gap-y-3 px-4 py-3 @lg:grid-cols-4">
        {vitals.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-2xs text-fg-secondary">{label}</dt>
            <dd className="text-sm font-semibold text-fg">{value}</dd>
          </div>
        ))}
      </dl>

      <div className="realm-surface px-2 py-3 @md:px-4">
        <table className="w-full border-collapse text-center text-xs tabular-nums" aria-label={t.abilitiesLabel}>
          <thead>
            <tr className="text-2xs text-fg-secondary">
              <th scope="col" className="sr-only">
                {t.abilitiesLabel}
              </th>
              {ABILITIES.map((ability) => (
                <th key={ability} scope="col" className="px-0.5 pb-1 font-semibold">
                  {dictionary.rules.abilityShort[ability]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="text-fg">
            <tr className="font-serif text-xl font-medium">
              <th scope="row" className="sr-only">
                {t.abilitiesLabel}
              </th>
              {ABILITIES.map((ability) => (
                <td key={ability} className="px-0.5 pb-1">
                  {data.abilities[ability].score}
                </td>
              ))}
            </tr>
            {(
              [
                [t.modifier, (ability) => abilityModifier(data.abilities[ability].score)],
                [t.save, (ability) => data.abilities[ability].save],
              ] satisfies [string, (ability: (typeof ABILITIES)[number]) => number][]
            ).map(([label, valueOf]) => (
              <tr key={label}>
                <th scope="row" className="pr-1 text-left text-2xs font-normal text-fg-secondary">
                  {label}
                </th>
                {ABILITIES.map((ability) => (
                  <td key={ability} className="px-0.5 py-1">
                    {signed(valueOf(ability))}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <FactRows rows={[...details, [t.challenge, challenge]]} />

      {MONSTER_SECTIONS.map((key) => {
        const section = data.sections[key];
        if (!section) return null;
        return (
          <section key={key} className="space-y-2">
            <h4 className="font-serif text-xl font-medium">{t.sections[key]}</h4>
            {section.intro && <RulesText text={text(section.intro)} />}
            {section.entries.map((entry, index) => (
              <RulesText key={index} text={`**${text(entry.name)}.** ${text(entry.text)}`} />
            ))}
          </section>
        );
      })}
      {srd && <SrdNotice dictionary={dictionary} modified={srd.modified} edition={data.edition} />}
    </article>
  );
}
