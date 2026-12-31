/**
 * ChoiceList: one of a few, each with a line that explains it, as rows with a
 * circle on one surface (redesign, stage 10). Short choices without a line
 * take SegmentedControl.
 */
import type { ReactNode } from 'react';
import { chooseByArrow } from '../../../lib/ui/choice-group';
import '../../../styles/campaign-setup.css';

interface ChoiceListProps<T extends string> {
  label: string;
  value: T;
  options: readonly { value: T; label: string; hint?: ReactNode }[];
  onChange: (value: T) => void;
}

export default function ChoiceList<T extends string>({ label, value, options, onChange }: ChoiceListProps<T>) {
  return (
    <div role="radiogroup" aria-label={label} className="realm-surface realm-setup-rows">
      {options.map((option) => (
        <button key={option.value} type="button" role="radio" aria-checked={option.value === value} className="realm-setup-choice" onClick={() => onChange(option.value)} onKeyDown={chooseByArrow}>
          <span className="realm-setup-choice__circle" aria-hidden="true" />
          <span className="min-w-0">
            <span className="realm-setup-name">{option.label}</span>
            {option.hint && <span className="realm-setup-hint">{option.hint}</span>}
          </span>
        </button>
      ))}
    </div>
  );
}
