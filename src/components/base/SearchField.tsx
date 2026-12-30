/**
 * SearchField: the one search input of the app (feedback 3.3). Search icon,
 * placeholder, clear button and Escape to clear. Styled by .realm-search in
 * global.css on top of .realm-input.
 */
import { useId, useImperativeHandle, useRef, type Ref } from 'react';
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
  /** Combobox use (ComboboxField): the listbox the input controls */
  combobox?: { listId: string; expanded: boolean; activeId?: string };
  onKeyDown?: (event: React.KeyboardEvent<HTMLInputElement>) => void;
  onFocus?: () => void;
  onBlur?: () => void;
  /** Access to the input, e.g. to focus it from a keyboard shortcut */
  inputRef?: Ref<HTMLInputElement | null>;
}

export default function SearchField({ label, value, onChange, placeholder, clearLabel, hideLabel = false, className, combobox, onKeyDown, onFocus, onBlur, inputRef }: SearchFieldProps) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  useImperativeHandle<HTMLInputElement | null, HTMLInputElement | null>(inputRef, () => input.current, []);
  const clear = () => {
    onChange('');
    input.current?.focus();
  };

  return (
    <div className={className ? `space-y-1.5 ${className}` : 'space-y-1.5'}>
      <label htmlFor={id} className={hideLabel ? 'sr-only' : 'realm-field-label'}>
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
          className="realm-input realm-input--field realm-search__input"
          role={combobox ? 'combobox' : undefined}
          aria-controls={combobox?.listId}
          aria-expanded={combobox ? combobox.expanded : undefined}
          aria-activedescendant={combobox?.activeId}
          aria-autocomplete={combobox ? 'list' : undefined}
          onChange={(event) => onChange(event.target.value)}
          onFocus={onFocus}
          onBlur={onBlur}
          onKeyDown={(event) => {
            onKeyDown?.(event);
            if (event.defaultPrevented) return;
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
