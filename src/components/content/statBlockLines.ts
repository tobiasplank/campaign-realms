/** The lines of a stat block as they are printed, for the stat block itself and for comparing two of them */
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/vocabulary';
import { localize, type LocalizedText } from '../../lib/srd/content';
import { MONSTER_DETAILS, type MonsterData } from '../../lib/srd/schema';
import { formatMessage } from '../../lib/ui/format';

const FRACTIONS: Record<number, string> = { 0.125: '1/8', 0.25: '1/4', 0.5: '1/2' };

/** "1/4" for 0.25, "17" for 17 */
export const formatChallengeRating = (value: number): string => FRACTIONS[value] ?? String(value);

export const signed = (value: number) => (value >= 0 ? `+${value}` : `−${Math.abs(value)}`);

/** A text of the stat block in the reader's language, else in English */
export const blockText = (value: LocalizedText, locale: string): string => localize(value, locale, ['en']);

type Lines = readonly (readonly [label: string, value: string])[];

export function statBlockLines(data: MonsterData, locale: string, dictionary: TranslationDictionary): { vitals: Lines; details: Lines; challenge: string } {
  const t = dictionary.statBlock;
  const number = new Intl.NumberFormat(locale);
  return {
    vitals: [
      [t.armorClass, String(data.armorClass)],
      [t.initiative, `${signed(data.initiative)} (${10 + data.initiative})`],
      [t.hitPoints, `${data.hitPoints.average} (${data.hitPoints.formula.replace('d', t.die).replace(/([+-])/, ' $1 ')})`],
      [t.speed, blockText(data.speedText, locale)],
    ],
    details: MONSTER_DETAILS.flatMap((key) => {
      const value = data.details[key];
      return value ? [[t.details[key], blockText(value, locale)] as const] : [];
    }),
    challenge: formatMessage(data.xpLair !== undefined ? t.challengeValueLair : t.challengeValue, {
      cr: formatChallengeRating(data.challengeRating),
      xp: number.format(data.xp),
      lair: data.xpLair !== undefined ? number.format(data.xpLair) : '',
      pb: signed(data.proficiencyBonus),
    }),
  };
}
