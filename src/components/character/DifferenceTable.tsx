/**
 * Values of a sheet before and after a change (proposals of the DM, own fixes,
 * takeover): short ones in one line, long texts below each other.
 */
import Icon from '../base/Icon';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/characters';
import { formatMessage } from '../../lib/ui/format';
import type { Difference } from './proposalText';

/** More characters than this, both values together, no longer read well in one line */
const LINE_CHARS = 48;
const isLong = ({ before, after }: Difference) => before.length + after.length > LINE_CHARS || /\n/.test(before + after);

export default function DifferenceTable({ differences, t }: { differences: readonly Difference[]; t: TranslationDictionary['proposals'] }) {
  if (differences.length === 0) return null;
  const arrow = <Icon name="arrow-right" className="mx-1 inline text-fg-secondary" />;
  return (
    <ul className="realm-list-rule">
      {differences.map((difference) => {
        const { label, before, after } = difference;
        const newValue = 'font-semibold text-gold';
        return (
          <li key={label} className="py-2 text-sm">
            {/* Read aloud as one sentence, without the arrow */}
            <span className="sr-only">{formatMessage(t.difference, { label, before, after })}</span>
            {isLong(difference) ? (
              <div aria-hidden="true" data-stacked className="space-y-1.5">
                <p>{label}</p>
                <p className="whitespace-pre-line break-words text-fg-secondary">{before}</p>
                <div className="flex items-start gap-1.5">
                  <span className="-ml-1 shrink-0">{arrow}</span>
                  <p className={`min-w-0 whitespace-pre-line break-words ${newValue}`}>{after}</p>
                </div>
              </div>
            ) : (
              <span aria-hidden="true" className="flex flex-wrap items-baseline justify-between gap-x-4">
                <span>{label}</span>
                <span className="min-w-0 break-words">
                  <span className="text-fg-secondary">{before}</span> {arrow} <strong className={newValue}>{after}</strong>
                </span>
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
