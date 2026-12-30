/** Values of a sheet before and after a change (proposals of the DM, own fixes, takeover) */
import Icon from '../base/Icon';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/characters';
import { formatMessage } from '../../lib/ui/format';
import type { Difference } from './proposalText';

export default function DifferenceTable({ differences, t }: { differences: readonly Difference[]; t: TranslationDictionary['proposals'] }) {
  if (differences.length === 0) return null;
  return (
    <ul className="realm-list-rule">
      {differences.map(({ label, before, after }) => (
        <li key={label} className="py-2 text-sm">
          <span className="sr-only">{formatMessage(t.difference, { label, before, after })}</span>
          <span aria-hidden="true" className="flex flex-wrap items-baseline justify-between gap-x-4">
            <span>{label}</span>
            <span className="min-w-0 break-words">
              <span className="text-fg-secondary">{before}</span> <Icon name="arrow-right" className="mx-1 inline text-fg-secondary" /> <strong className="font-semibold text-gold">{after}</strong>
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}
