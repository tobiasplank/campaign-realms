/**
 * TextField: labeled text input or textarea for React islands.
 * Styled by the token-based .realm-input class in global.css.
 * Shows a required marker, optional character counter, hint and error;
 * passwords can be shown with the eye at their end.
 */
import { useId, useState, type ChangeEvent } from 'react';
import Icon from './Icon';
import RevealButton from './RevealButton';

interface TextFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  required?: boolean;
  /** Renders a textarea with this many rows instead of a single-line input */
  rows?: number;
  maxLength?: number;
  /** Shows "current / maxLength" next to the label */
  showCounter?: boolean;
  hint?: string;
  error?: string | null;
  disabled?: boolean;
  autoComplete?: string;
  /** Single-line inputs only */
  type?: 'text' | 'password';
  /** What `fieldText` finds it by at submit; no `name`, so the browser never puts the value into an address */
  field?: string;
  /** Keeps the label for screen readers only (table cells with a column header) */
  hideLabel?: boolean;
  className?: string;
}

export default function TextField({
  label,
  value,
  onChange,
  placeholder,
  required = false,
  rows,
  maxLength,
  showCounter = false,
  hint,
  error,
  disabled = false,
  autoComplete,
  type = 'text',
  field,
  hideLabel = false,
  className,
}: TextFieldProps) {
  const id = useId();
  const [shown, setShown] = useState(false);
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  const handleChange = (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(event.target.value);

  const sharedProps = {
    id,
    value,
    placeholder,
    required,
    maxLength,
    disabled,
    autoComplete,
    'data-field': field,
    className: 'realm-input realm-input--field',
    'aria-invalid': error ? true : undefined,
    'aria-describedby': describedBy,
    onChange: handleChange,
  };

  return (
    <div className={className ? `space-y-1.5 ${className}` : 'space-y-1.5'}>
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id} className={hideLabel ? 'sr-only' : 'realm-field-label'}>
          {label}
          {required && (
            <span className="text-accent ml-1" aria-hidden="true">
              *
            </span>
          )}
        </label>
        {showCounter && maxLength !== undefined && (
          <span className={error ? 'text-2xs text-danger' : 'text-2xs text-fg-faint'}>
            {value.length} / {maxLength}
          </span>
        )}
      </div>

      {rows ? (
        <textarea rows={rows} {...sharedProps} />
      ) : type === 'password' ? (
        <div className="relative">
          <input {...sharedProps} type={shown ? 'text' : 'password'} className={`${sharedProps.className} realm-input--reveal`} />
          <RevealButton shown={shown} disabled={disabled} onChange={setShown} />
        </div>
      ) : (
        <input type={type} {...sharedProps} />
      )}

      {error ? (
        <p id={`${id}-error`} className="realm-field-error">
          <Icon name="alert-circle" />
          <span>{error}</span>
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-2xs text-fg-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
