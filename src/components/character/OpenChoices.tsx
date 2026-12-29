/**
 * Choices from creating the character or gaining a level that nobody has made
 * yet: one quiet card on one's own sheet, a line each with what is missing,
 * where it comes from and a link to the step of the wizard. Free places among
 * prepared spells never stand here, the spellbook shows them.
 */
import { useId } from 'react';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/openChoices';
import type { ChoiceSlot } from '../../lib/rules/srd521/types';
import { formatMessage } from '../../lib/ui/format';
import type { RulesLabels } from './labels';

export interface OpenChoice {
  slot: ChoiceSlot;
  picked: number;
  href: string;
}

export default function OpenChoices({ choices, labels, dictionary }: { choices: readonly OpenChoice[]; labels: RulesLabels; dictionary: TranslationDictionary }) {
  const t = dictionary.openChoices;
  const id = useId();
  return (
    <section className="space-y-3 rounded-xl border border-line-subtle realm-surface p-5" aria-labelledby={id}>
      <div className="space-y-1">
        <h2 id={id} className="font-serif text-lg font-bold text-heading">
          {t.title}
        </h2>
        <p className="text-sm text-fg-secondary">{t.text}</p>
      </div>
      <ul className="divide-y divide-line-subtle">
        {choices.map(({ slot, picked, href }) => {
          const { title, source } = labels.slotParts(slot);
          const texts = source ? t.from : t.plain;
          const text = slot.count === 1 ? texts.one : picked === 0 ? texts.none : texts.some;
          return (
            <li key={slot.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 last:pb-0">
              <div className="min-w-0 flex-1 basis-60">
                <p className="text-sm font-semibold text-fg">{title}</p>
                <p className="text-xs text-fg-muted">{formatMessage(text, { source: source ?? '', count: slot.count, picked })}</p>
              </div>
              <a className="realm-btn realm-btn--secondary realm-btn--sm" href={href} aria-label={formatMessage(t.chooseFor, { title })}>
                {t.choose}
              </a>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
