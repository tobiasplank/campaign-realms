/**
 * NumberField: labeled number input for React islands, styled like
 * TextField (.realm-input). Keeps the typed text while editing, so "-" or
 * an empty field can be typed; reports a number (or null when `optional`
 * and empty) once the text is a valid number in range.
 */
import { useEffect, useId, useState, type ReactNode } from 'react';

interface NumberFieldProps {
  label: string;
  value: number | null;
  onChange: (value: number | null) => void;
  min?: number;
  max?: number;
  /** 1 for whole numbers (default), 0.01 for prices */
  step?: number;
  /** Empty is allowed and reported as null */
  optional?: boolean;
  hint?: string;
  disabled?: boolean;
  /** Keeps the label for screen readers only (table cells with a column header) */
  hideLabel?: boolean;
  /** Decorative symbol before the label (coin icons) */
  labelIcon?: ReactNode;
  /** Unit inside the field at its end ("XP", "%"); the label names it for screen readers */
  unit?: string;
  className?: string;
}

export default function NumberField({ label, value, onChange, min, max, step = 1, optional = false, hint, disabled = false, hideLabel = false, labelIcon, unit, className }: NumberFieldProps) {
  const id = useId();
  const [text, setText] = useState(value === null ? '' : String(value));
  const [invalid, setInvalid] = useState(false);

  // Follow changes from outside (templates, derived values) unless the text already means that value
  useEffect(() => {
    const current = text.trim() === '' ? null : Number(text.replace(',', '.'));
    if (current !== value) {
      setText(value === null ? '' : String(value));
      setInvalid(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- only outside changes of `value` matter here; the typed text is compared, not tracked
  }, [value]);

  const handle = (next: string) => {
    setText(next);
    const trimmed = next.trim().replace(',', '.');
    if (trimmed === '') {
      setInvalid(!optional);
      if (optional) onChange(null);
      return;
    }
    const number = Number(trimmed);
    const valid =
      Number.isFinite(number) &&
      (step >= 1 ? Number.isInteger(number) : true) &&
      (min === undefined || number >= min) &&
      (max === undefined || number <= max);
    setInvalid(!valid);
    if (valid) onChange(number);
  };

  const input = (
    <input
      id={id}
      type="text"
      inputMode={step >= 1 && (min === undefined || min >= 0) ? 'numeric' : 'decimal'}
      className={['realm-input', !hideLabel && 'realm-input--field', unit && 'realm-input--unit'].filter(Boolean).join(' ')}
      value={text}
      disabled={disabled}
      aria-invalid={invalid ? true : undefined}
      aria-describedby={hint ? `${id}-hint` : undefined}
      onChange={(event) => handle(event.target.value)}
      onBlur={() => {
        if (invalid) {
          setText(value === null ? '' : String(value));
          setInvalid(false);
        }
      }}
    />
  );

  return (
    <div className={className ? `space-y-1.5 ${className}` : 'space-y-1.5'}>
      <label htmlFor={id} className={hideLabel ? 'sr-only' : 'realm-field-label'}>
        {labelIcon ? (
          <span className="flex items-center gap-1.5">
            {labelIcon}
            {label}
          </span>
        ) : (
          label
        )}
      </label>
      {unit ? (
        <span className="relative block">
          {input}
          <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-2xs text-fg-muted">
            {unit}
          </span>
        </span>
      ) : (
        input
      )}
      {hint && (
        <p id={`${id}-hint`} className="text-2xs text-fg-muted">
          {hint}
        </p>
      )}
    </div>
  );
}
