/**
 * One of a few ways, a row each with a round mark (redesign, stage 6): how a
 * spell is cast, what an item is repaired with, which condition it gets.
 */
import type { ReactNode } from 'react';
import '../../../styles/sheet.css';

export interface Way<T> {
  value: T;
  label: string;
  detail?: ReactNode;
  disabled?: boolean;
}

export default function WayList<T extends string | number>({ ways, value, onChange, labelledBy }: { ways: readonly Way<T>[]; value: T; onChange: (value: T) => void; labelledBy: string }) {
  return (
    <div className="realm-surface realm-list-rule px-4" role="radiogroup" aria-labelledby={labelledBy}>
      {ways.map((way) => (
        <label key={way.value} className="realm-way">
          <input type="radio" name={labelledBy} checked={way.value === value} disabled={way.disabled} onChange={() => onChange(way.value)} />
          <span className="min-w-0">
            <span className="block font-serif text-base leading-tight font-semibold">{way.label}</span>
            {way.detail && <span className="block text-2xs text-fg-secondary">{way.detail}</span>}
          </span>
        </label>
      ))}
    </div>
  );
}
