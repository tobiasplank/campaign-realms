/**
 * SearchField: the one search input of the app (feedback 3.3). Search icon,
 * placeholder, clear button and Escape to clear. Styled by .realm-search in
 * global.css on top of .realm-input.
 */
import { useId, useRef } from 'react';
import Icon from './Icon';

interface SearchFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  /** Accessible label of the clear button */
  clearLabel: string;
  /** Keeps the label for screen readers only */
  hideLabel?: boolean;
  className?: string;
}

export default function SearchField({ label, value, onChange, placeholder, clearLabel, hideLabel = false, className }: SearchFieldProps) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const clear = () => {
    onChange('');
    input.current?.focus();
  };

  return (
    <div className={className ? `space-y-1.5 ${className}` : 'space-y-1.5'}>
      <label htmlFor={id} className={hideLabel ? 'sr-only' : 'text-sm font-medium text-fg'}>
        {label}
      </label>
      <div className="realm-search">
        <Icon name="search" className="realm-search__icon" aria-hidden="true" />
        <input
          ref={input}
          id={id}
          type="search"
          value={value}
          placeholder={placeholder}
          autoComplete="off"
          spellCheck={false}
          className="realm-input realm-search__input"
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && value) {
              event.preventDefault();
              onChange('');
            }
          }}
        />
        {value && (
          <button type="button" className="realm-search__clear" onClick={clear} aria-label={clearLabel}>
            <Icon name="close" />
          </button>
        )}
      </div>
    </div>
  );
}
