import type { ReactNode } from 'react';

/** What a rules entry says in a word or two, each a row on one surface: the name of the fact, then its value (redesign, stage 10) */
export default function FactRows({ rows }: { rows: readonly (readonly [label: string, value: ReactNode])[] }) {
  if (rows.length === 0) return null;
  return (
    <dl className="realm-surface realm-list-rule px-4">
      {rows.map(([label, value]) => (
        <div key={label} className="grid grid-cols-[minmax(6.75rem,2fr)_minmax(0,3fr)] items-center gap-x-3 py-2">
          <dt className="hyphens-auto break-words text-2xs text-fg-secondary">{label}</dt>
          <dd className="break-words text-xs font-semibold text-fg">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
