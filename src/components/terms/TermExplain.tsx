/**
 * Explains a word of the rules in everyday language and what it means for
 * the character (plan 20261229_plan_fight_field.md). Words inside the text
 * that have an explanation of their own open it right below.
 */
import { useState } from 'react';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/terms';
import '../../i18n/parts/vocabulary';
import { ownTerm, type OwnTermInput } from '../../lib/terms/ownTerms';
import { termName, termParts, termText, type TermId } from '../../lib/terms/terms';
import { formatMessage } from '../../lib/ui/format';
import { useSupplies } from '../character/useSupplies';

export interface TermExplainProps {
  id: TermId;
  dictionary: TranslationDictionary;
  locale: string;
  /** The character it is explained for; without one only the general text shows */
  own: Omit<OwnTermInput, 'dictionary' | 'locale'> | null;
}

export default function TermExplain({ id, dictionary, locale, own }: TermExplainProps) {
  const supplies = useSupplies();
  const [open, setOpen] = useState<TermId | null>(null);
  const range = own?.weapons.find((entry) => entry.attack.distance)?.attack.distance;
  // Where ammunition isn't used up, neither the text nor the count holds
  const uncounted = id === 'ammunition' && !supplies.ammunition;
  const mine = own && !uncounted && ownTerm(id, { ...own, dictionary, locale });
  return (
    <div className="space-y-1.5 text-sm text-fg">
      <p>
        {termParts(uncounted ? dictionary.terms.uncounted : termText(id, dictionary, range, locale), dictionary).map((part, index) =>
          typeof part === 'string' ? (
            part
          ) : (
            <button
              key={index}
              type="button"
              className="realm-term"
              aria-expanded={open === part.term}
              aria-label={formatMessage(dictionary.terms.details, { name: part.word })}
              onClick={() => setOpen(open === part.term ? null : part.term)}
            >
              {part.word}
            </button>
          ),
        )}
      </p>
      {mine && (
        <p>
          <span className="font-semibold text-heading">{dictionary.terms.own.label}</span> {mine}
        </p>
      )}
      {open && (
        <div className="realm-term-box" role="status">
          <p className="font-semibold text-heading">{termName(open, dictionary)}</p>
          <TermExplain key={open} id={open} dictionary={dictionary} locale={locale} own={own} />
        </div>
      )}
    </div>
  );
}
