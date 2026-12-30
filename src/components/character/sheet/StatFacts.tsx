/**
 * Values with their names in the windows of the sheet (redesign, stage 6):
 * one row each on a leaf, the value large at its end. A row may say below
 * its name where the value comes from.
 */
import '../../../styles/play.css';

export type StatFact = readonly [term: string, value: string, from?: string | null];

export default function StatFacts({ rows }: { rows: readonly StatFact[] }) {
  return (
    <dl className="realm-surface realm-list-rule px-4">
      {rows.map(([term, value, from]) => (
        <div key={term} className="flex min-h-12 items-center justify-between gap-4 py-1.5">
          <dt className="min-w-0 text-sm font-semibold">
            {term}
            {from && <span className="block text-xs font-normal text-fg-secondary">{from}</span>}
          </dt>
          <dd className="realm-num max-w-3/5 shrink-0 text-right text-lg font-semibold text-fg">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
