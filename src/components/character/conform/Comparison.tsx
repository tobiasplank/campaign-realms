/**
 * The character before and after its adjustment to the campaign's rules
 * (redesign, stage 6): two cards beside each other, on narrow screens one
 * table. Lists such as spells would fill a column, so they only say what goes
 * and what is new. When no value changes, one card says so instead of two that
 * look the same.
 */
import type { ReactNode } from 'react';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/advancing';
import { formatMessage } from '../../../lib/ui/format';
import type { Difference } from '../proposalText';
import '../../../styles/conform.css';

interface Side {
  title: string;
  caption: string;
  /** Classes and levels */
  line: string;
}

interface ComparisonProps {
  rows: Difference[];
  picture: ReactNode;
  before: Side;
  after: Side;
  /** The new values wait for a roll, so nothing can be said about them yet */
  waiting: boolean;
  t: TranslationDictionary['conform'];
}

export default function Comparison({ rows, picture, before, after, waiting, t }: ComparisonProps) {
  const values = rows.filter((row) => !row.lost);
  const lists = rows.filter((row) => row.lost);
  const same = !waiting && values.length === 0 && before.line === after.line;
  const face = (
    <span className="realm-conform__picture" aria-hidden="true">
      {picture}
    </span>
  );
  const card = (side: Side, value: 'before' | 'after') => (
    <section className="realm-surface min-w-0 p-4" aria-label={side.title}>
      <div className="flex items-center gap-3">
        {face}
        <div className="min-w-0">
          <h3 className="font-serif text-xl font-medium text-heading">{side.title}</h3>
          <p className="text-2xs text-fg-secondary">{side.caption}</p>
          <p className="text-sm text-fg">{side.line}</p>
        </div>
      </div>
      {values.length > 0 && (
        <dl className="realm-list-rule mt-3">
          {values.map((row) => (
            <div key={row.label} className="realm-conform__value">
              <dt>{row.label}</dt>
              <dd data-new={value === 'after' || undefined}>{row[value]}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
  return (
    <div className="min-w-0 space-y-4">
      {same ? (
        <div className="realm-surface flex items-center gap-3 p-4">
          {face}
          <div className="min-w-0">
            <p className="font-serif text-xl text-heading">{t.sameValues}</p>
            <p className="text-sm text-fg">{after.line}</p>
          </div>
        </div>
      ) : (
        <div className="realm-conform__cards">
          {card(before, 'before')}
          {card(after, 'after')}
        </div>
      )}
      {(values.length > 0 || before.line !== after.line) && (
        <div className="realm-surface realm-conform__table">
          <table>
            <thead>
              <tr>
                <td />
                <th scope="col">{before.title}</th>
                <th scope="col">{after.title}</th>
              </tr>
            </thead>
            <tbody>
              {before.line !== after.line && (
                <tr>
                  <th scope="row">{t.classes}</th>
                  <td>{before.line}</td>
                  <td data-new>{after.line}</td>
                </tr>
              )}
              {values.map((row) => (
                <tr key={row.label}>
                  <th scope="row">{row.label}</th>
                  <td>{row.before}</td>
                  <td data-new>{row.after}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {lists.length > 0 && (
        <dl className="realm-surface realm-list-rule px-4">
          {lists.map(({ label, lost = [], gained = [] }) => (
            <div key={label} className="space-y-0.5 py-2.5">
              <dt className="text-sm font-semibold text-fg">{label}</dt>
              {lost.length > 0 && <dd className="text-xs break-words hyphens-auto text-fg-secondary">{formatMessage(t.lost, { names: lost.join(', ') })}</dd>}
              {gained.length > 0 && <dd className="text-xs break-words hyphens-auto text-fg">{formatMessage(t.gained, { names: gained.join(', ') })}</dd>}
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
