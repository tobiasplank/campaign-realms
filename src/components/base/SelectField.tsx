/**
 * SelectField: labeled native select for React islands, styled like
 * TextField (.realm-input).
 */
import { useId } from 'react';

interface SelectOption<T extends string> {
  value: T;
  label: string;
}

interface SelectFieldProps<T extends string> {
  label: string;
  value: T;
  options: readonly SelectOption<T>[];
  onChange: (value: T) => void;
  hint?: string;
  disabled?: boolean;
  /** Keeps the label for screen readers only (compact rows) */
  hideLabel?: boolean;
  className?: string;
}

export default function SelectField<T extends string>({ label, value, options, onChange, hint, disabled = false, hideLabel = false, className }: SelectFieldProps<T>) {
  const id = useId();
  return (
    <div className={className ? `space-y-1.5 ${className}` : 'space-y-1.5'}>
      <label htmlFor={id} className={hideLabel ? 'sr-only' : 'realm-field-label'}>
        {label}
      </label>
      <select
        id={id}
        className="realm-input realm-input--field realm-select"
        value={value}
        disabled={disabled}
        aria-describedby={hint ? `${id}-hint` : undefined}
        onChange={(event) => onChange(event.target.value as T)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {hint && (
        <p id={`${id}-hint`} className="text-2xs text-fg-muted">
          {hint}
        </p>
      )}
    </div>
  );
}
