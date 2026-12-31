/**
 * Toggle: React counterpart of Toggle.astro (on/off switch).
 * Uses the same .toggle-* classes from global.css, so both look identical.
 */
import { useId } from 'react';

interface ToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
  description?: string;
  /** Accessible name when no visible label is rendered */
  ariaLabel?: string;
  disabled?: boolean;
  variant?: 'default' | 'gold' | 'subtle';
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export default function Toggle({
  checked,
  onChange,
  label,
  description,
  ariaLabel,
  disabled = false,
  variant = 'default',
  size = 'md',
  className,
}: ToggleProps) {
  const id = useId();
  const wrapperClasses = [
    'toggle-wrapper flex items-center justify-between gap-4 select-none',
    disabled && 'toggle-wrapper--disabled',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={wrapperClasses}>
      {(label || description) && (
        <label htmlFor={id} className="toggle-text-block cursor-pointer flex-1 space-y-0.5">
          {label && <span className="block text-sm font-semibold text-fg-secondary">{label}</span>}
          {description && <span className="block text-xs text-fg-muted leading-relaxed">{description}</span>}
        </label>
      )}

      {/* eslint-disable-next-line jsx-a11y-x/label-has-associated-control -- the switch input inside carries the label or aria-label */}
      <label
        htmlFor={id}
        className={`toggle-control relative inline-flex items-center cursor-pointer shrink-0 toggle--${size} toggle--${variant} toggle--shape-rounded`}
      >
        <input
          type="checkbox"
          role="switch"
          id={id}
          checked={checked}
          disabled={disabled}
          aria-label={label ? undefined : ariaLabel}
          className="sr-only toggle-input"
          onChange={(event) => onChange(event.target.checked)}
        />
        <span className="toggle-track" aria-hidden="true" />
        <span className="toggle-thumb" aria-hidden="true">
          <span className="toggle-thumb-inner" />
        </span>
      </label>
    </div>
  );
}
