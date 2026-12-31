/**
 * ChoiceRows: one choice among a few, each a row with a circle and a line
 * that says what it means, all on one surface (redesign, plan
 * 20261230_plan_redesign_foundation.md). For short words beside each other:
 * `SegmentedControl`; for long lists: `SelectField`.
 */
import { useId, type ReactNode } from 'react';

export interface ChoiceRow<T extends string> {
  value: T;
  label: string;
  detail?: string;
  disabled?: boolean;
  /** Before the name, e.g. a picture */
  picture?: ReactNode;
}

interface ChoiceRowsProps<T extends string> {
  label: string;
  value: T | null;
  onChange: (value: T) => void;
  options: readonly ChoiceRow<T>[];
  /** Keeps the label for screen readers only (the page's title says it) */
  hideLabel?: boolean;
  hint?: string;
  className?: string;
}

export default function ChoiceRows<T extends string>({ label, value, onChange, options, hideLabel = false, hint, className }: ChoiceRowsProps<T>) {
  const id = useId();
  return (
    <fieldset className={className} aria-describedby={hint ? `${id}-hint` : undefined}>
      <legend className={hideLabel ? 'sr-only' : 'realm-field-label mb-1.5'}>{label}</legend>
      <div className="realm-surface realm-list-rule realm-choice-rows">
        {options.map((option) => (
          <label key={option.value} data-disabled={option.disabled || undefined}>
            <input type="radio" name={id} className="realm-checkbox__input" checked={option.value === value} disabled={option.disabled} onChange={() => onChange(option.value)} />
            <span className="realm-choice-rows__circle" aria-hidden="true" />
            {option.picture}
            <span className="min-w-0 flex-1">
              <span className="realm-picture-rows__name">{option.label}</span>
              {option.detail && <span className="realm-picture-rows__detail">{option.detail}</span>}
            </span>
          </label>
        ))}
      </div>
      {hint && (
        <p id={`${id}-hint`} className="mt-1.5 text-2xs text-fg-muted">
          {hint}
        </p>
      )}
    </fieldset>
  );
}
