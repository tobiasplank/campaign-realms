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
import { localize, type LocalizedText } from '../../lib/srd/content';
import { ABILITIES, MONSTER_DETAILS, MONSTER_SECTIONS, type MonsterData } from '../../lib/srd/schema';
import { formatMessage } from '../../lib/ui/format';
import RulesText from '../base/RulesText';
import Tag from '../base/Tag';

interface StatBlockProps {
  name: LocalizedText;
  data: MonsterData;
  locale: string;
  dictionary: TranslationDictionary;
  className?: string;
  /** An SRD stat block: shows the CC-BY notice, with the adaptation note when a platform admin changed it (audit WP-07) */
  srd?: { modified?: boolean };
}

const FRACTIONS: Record<number, string> = { 0.125: '1/8', 0.25: '1/4', 0.5: '1/2' };

/** "1/4" for 0.25, "17" for 17 */
export const formatChallengeRating = (value: number): string => FRACTIONS[value] ?? String(value);

const signed = (value: number) => (value >= 0 ? `+${value}` : `−${Math.abs(value)}`);

export default function StatBlock({ name, data, locale, dictionary, className, srd }: StatBlockProps) {
  const t = dictionary.statBlock;
  const text = (value: LocalizedText) => localize(value, locale, ['en']);
  const number = new Intl.NumberFormat(locale);
  const challenge = formatMessage(data.xpLair !== undefined ? t.challengeValueLair : t.challengeValue, {
    cr: formatChallengeRating(data.challengeRating),
    xp: number.format(data.xp),
    lair: data.xpLair !== undefined ? number.format(data.xpLair) : '',
    pb: signed(data.proficiencyBonus),
  });
  const vitals: [string, string][] = [
    [t.armorClass, String(data.armorClass)],
    [t.initiative, `${signed(data.initiative)} (${10 + data.initiative})`],
    [t.hitPoints, `${data.hitPoints.average} (${data.hitPoints.formula.replace('d', t.die).replace(/([+-])/, ' $1 ')})`],
    [t.speed, text(data.speedText)],
  ];
  const details = MONSTER_DETAILS.flatMap((key) => {
    const value = data.details[key];
    return value ? [[t.details[key], text(value)] as const] : [];
  });

  return (
    <article className={`@container rounded-xl border border-line bg-surface p-4 sm:p-5 space-y-4 ${className ?? ''}`}>
      <header className="space-y-1">
        <h3 className="font-serif text-xl font-semibold text-heading">{text(name)}</h3>
        {data.edition === '5.1' && <Tag>{dictionary.srdEntry.edition51}</Tag>}
        <p className="text-xs italic text-fg-muted">{text(data.typeLine)}</p>
      </header>

      <dl className="grid grid-cols-2 @md:grid-cols-4 gap-2 border-t border-line-gold pt-3">
        {vitals.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-2xs font-semibold uppercase tracking-wider text-fg-muted">{label}</dt>
            <dd className="text-sm text-fg">{value}</dd>
          </div>
        ))}
      </dl>

      <table className="w-full border-collapse text-center text-xs" aria-label={t.abilitiesLabel}>
        <thead>
          <tr className="text-2xs text-fg-muted">
            <th scope="col" className="sr-only">
              {t.abilitiesLabel}
            </th>
            {ABILITIES.map((ability) => (
              <th key={ability} scope="col" className="px-0.5 @md:px-1 pb-1 font-bold @md:tracking-wider">
                {dictionary.rules.abilityShort[ability]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="font-mono text-fg">
          <tr className="bg-surface-sunken/60">
            <th scope="row" className="sr-only">
              {t.abilitiesLabel}
            </th>
            {ABILITIES.map((ability) => (
              <td key={ability} className="px-0.5 @md:px-1 py-1 font-semibold">
                {data.abilities[ability].score}
              </td>
            ))}
          </tr>
          <tr>
            <th scope="row" className="pr-1 text-left text-2xs font-normal text-fg-muted">
              {t.modifier}
            </th>
            {ABILITIES.map((ability) => (
              <td key={ability} className="px-0.5 @md:px-1 py-1">
                {signed(abilityModifier(data.abilities[ability].score))}
              </td>
            ))}
          </tr>
          <tr className="bg-surface-sunken/60">
            <th scope="row" className="pr-1 text-left text-2xs font-normal text-fg-muted">
              {t.save}
            </th>
            {ABILITIES.map((ability) => (
              <td key={ability} className="px-0.5 @md:px-1 py-1">
                {signed(data.abilities[ability].save)}
              </td>
            ))}
          </tr>
        </tbody>
      </table>

      <dl className="space-y-1 border-t border-line-gold pt-3 text-xs text-fg-secondary">
        {details.map(([label, value]) => (
          <div key={label}>
            <dt className="inline font-semibold text-fg">{label} </dt>
            <dd className="inline">{value}</dd>
          </div>
        ))}
        <div>
          <dt className="inline font-semibold text-fg">{t.challenge} </dt>
          <dd className="inline">{challenge}</dd>
        </div>
      </dl>

      {MONSTER_SECTIONS.map((key) => {
        const section = data.sections[key];
        if (!section) return null;
        return (
          <section key={key} className="space-y-2">
            <h4 className="border-b border-line-gold pb-1 font-serif text-base font-semibold text-gold">{t.sections[key]}</h4>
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
