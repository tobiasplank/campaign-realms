/**
 * Checkbox: React counterpart of Checkbox.astro (same .realm-checkbox styling).
 * The native input stays in the DOM for keyboard and screen reader support.
 */
import { useId } from 'react';
import Icon from './Icon';

interface CheckboxProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
  /** Keeps the label for screen readers only (a box next to a heading) */
  hideLabel?: boolean;
  className?: string;
}

export default function Checkbox({ checked, onChange, label, description, disabled = false, hideLabel = false, className }: CheckboxProps) {
  const id = useId();
  const classes = ['realm-checkbox', disabled && 'realm-checkbox--disabled', className].filter(Boolean).join(' ');

  return (
    <label htmlFor={id} className={classes}>
      <input
        type="checkbox"
        id={id}
        className="realm-checkbox__input"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="realm-checkbox__box" aria-hidden="true">
        <Icon name="check" size="0.875rem" className="realm-checkbox__check" />
      </span>
      <span className={hideLabel ? 'sr-only' : 'realm-checkbox__text'}>
        <span className="realm-checkbox__label">{label}</span>
        {description && <span className="realm-checkbox__description">{description}</span>}
      </span>
    </label>
  );
}
