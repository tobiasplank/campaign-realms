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
    <section className="space-y-3 rounded-xl border border-line-subtle realm-surface p-5" aria-labelledby={id}>
      <div className="space-y-1">
        <h2 id={id} className="font-serif text-lg font-bold text-heading">
          {t.title}
        </h2>
        <p className="text-sm text-fg-secondary">{kinds.size > 1 ? t.textBoth : kinds.has('fix') ? t.textFix : t.text}</p>
      </div>
      <ul className="divide-y divide-line-subtle">
        {points.map(({ key, title, text, kind, href }) => (
          <li key={key} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 last:pb-0">
            <div className="min-w-0 flex-1 basis-60">
              <p className="text-sm font-semibold text-fg">{title}</p>
              <p className="text-xs text-fg-muted">{text}</p>
            </div>
            <a className="realm-btn realm-btn--secondary realm-btn--sm" href={href} aria-label={formatMessage(kind === 'open' ? t.chooseFor : t.changeFor, { title })}>
              {kind === 'open' ? t.choose : t.change}
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
