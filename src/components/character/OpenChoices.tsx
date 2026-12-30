/**
 * What is still open on one's own sheet: one quiet card, a line each with
 * what is missing or doesn't fit (`openPoint`) and a link to the step of the
 * wizard. Free places among prepared spells never stand here, the spellbook
 * shows them.
 */
import { useId } from 'react';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/openChoices';
import { formatMessage } from '../../lib/ui/format';
import type { OpenPoint } from './openPoints';

export default function OpenChoices({ points, dictionary }: { points: readonly (OpenPoint & { href: string })[]; dictionary: TranslationDictionary }) {
  const t = dictionary.openChoices;
  const id = useId();
  const kinds = new Set(points.map((point) => point.kind));
  return (
    <section className="space-y-2" aria-labelledby={id}>
      <div className="space-y-1">
        <h2 id={id} className="font-serif text-xl font-medium text-heading">
          {t.title}
        </h2>
        <p className="text-sm text-fg-secondary">{kinds.size > 1 ? t.textBoth : kinds.has('fix') ? t.textFix : t.text}</p>
      </div>
      <ul className="realm-surface realm-list-rule px-4">
        {points.map(({ key, title, text, kind, href }) => (
          <li key={key} className="flex items-center justify-between gap-3 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-fg">{title}</p>
              <p className="text-xs text-fg-secondary">{text}</p>
            </div>
            <a className="realm-btn realm-btn--secondary shrink-0" href={href} aria-label={formatMessage(kind === 'open' ? t.chooseFor : t.changeFor, { title })}>
              {kind === 'open' ? t.choose : t.change}
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
