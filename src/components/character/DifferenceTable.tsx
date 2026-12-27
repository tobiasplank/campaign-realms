/** Values of a sheet before and after a change (proposals of the DM, own fixes, takeover) */
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/characters';
import type { Difference } from './proposalText';

export default function DifferenceTable({ differences, t }: { differences: readonly Difference[]; t: TranslationDictionary['proposals'] }) {
  if (differences.length === 0) return null;
  return (
    <table className="w-full text-xs max-sm:block sm:table-fixed">
      <thead className="max-sm:block">
        <tr className="text-left text-fg-muted max-sm:grid max-sm:grid-cols-2 max-sm:gap-x-3">
          <th className="font-medium py-1 pr-2 sm:w-1/4 max-sm:sr-only">{t.effect}</th>
          <th className="font-medium py-1 pr-2">{t.before}</th>
          <th className="font-medium py-1">{t.after}</th>
        </tr>
      </thead>
      <tbody className="max-sm:block">
        {differences.map((difference) => (
          <tr key={difference.label} className="border-t border-line-subtle max-sm:grid max-sm:grid-cols-2 max-sm:gap-x-3">
            <td className="py-1 pr-2 align-top break-words text-fg-secondary max-sm:col-span-2 max-sm:pb-0">{difference.label}</td>
            <td className="py-1 pr-2 align-top break-words text-fg-muted">{difference.before}</td>
            <td className="py-1 align-top break-words text-fg">{difference.after}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
