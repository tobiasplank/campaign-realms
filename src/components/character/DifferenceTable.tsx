/** Values of a sheet before and after a change (proposals of the DM, own fixes, takeover) */
import Icon from '../base/Icon';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/characters';
import { formatMessage } from '../../lib/ui/format';
import type { Difference } from './proposalText';

export default function DifferenceTable({ differences, t }: { differences: readonly Difference[]; t: TranslationDictionary['proposals'] }) {
  if (differences.length === 0) return null;
  return (
    <>
      {/* One line per value on phones */}
      <ul className="divide-y divide-line-subtle text-xs sm:hidden">
        {differences.map(({ label, before, after }) => (
          <li key={label} className="py-1.5">
            <span className="sr-only">{formatMessage(t.difference, { label, before, after })}</span>
            <span aria-hidden="true" className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="text-fg-secondary">{label}</span>
              <span className="min-w-0 break-words">
                <span className="text-fg-muted">{before}</span> <Icon name="arrow-right" className="inline text-fg-muted" /> <span className="font-semibold text-fg">{after}</span>
              </span>
            </span>
          </li>
        ))}
      </ul>
      <table className="hidden w-full table-fixed text-xs sm:table">
        <thead>
          <tr className="text-left text-fg-muted">
            <th className="w-1/4 font-medium py-1 pr-2">{t.effect}</th>
            <th className="font-medium py-1 pr-2">{t.before}</th>
            <th className="font-medium py-1">{t.after}</th>
          </tr>
        </thead>
        <tbody>
          {differences.map((difference) => (
            <tr key={difference.label} className="border-t border-line-subtle">
              <td className="py-1 pr-2 align-top break-words text-fg-secondary">{difference.label}</td>
              <td className="py-1 pr-2 align-top break-words text-fg-muted">{difference.before}</td>
              <td className="py-1 align-top break-words text-fg">{difference.after}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
