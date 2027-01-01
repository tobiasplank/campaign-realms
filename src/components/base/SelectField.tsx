/**
 * SelectField: one of several values, chosen from a list in the look of the
 * app (src/lib/ui/selectList.ts). Pages without React take SelectField.astro.
 */
import { useEffect, useId, useRef } from 'react';
import { getTranslations } from '../../i18n';
import { pageLocale } from '../../i18n/load';
import '../../i18n/parts/base';
import { chosenIndex, SEARCH_FROM, selectList, type SelectList } from '../../lib/ui/selectList';
import Icon, { type IconName } from './Icon';

interface SelectOption<T extends string> {
  value: T;
  label: string;
  /** Stands before the name in the open list; names without one line up with the others */
  icon?: IconName;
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
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<SelectList>(undefined);
  const now = useRef({ label, value, options, onChange });
  now.current = { label, value, options, onChange };
  useEffect(() => {
    if (!button.current) return;
    list.current = selectList(
      button.current,
      () => {
        const { search, noMatches, close } = getTranslations(pageLocale()).ui;
        return { ...now.current, words: { search, none: noMatches, close } };
      },
      (value) => {
        const chosen = now.current.options.find((option) => option.value === value);
        if (chosen) now.current.onChange(chosen.value);
      },
    );
    return () => list.current?.destroy();
  }, []);
  useEffect(() => list.current?.refresh());
  // The field is as wide as its longest value, whichever is chosen
  const widest = options.reduce((longest, option) => (option.label.length > longest.length ? option.label : longest), '');
  return (
    <div className={className ? `space-y-1.5 ${className}` : 'space-y-1.5'}>
      <label id={`${id}-name`} htmlFor={id} className={hideLabel ? 'sr-only' : 'realm-field-label'}>
        {label}
      </label>
      <div>
        <button
          ref={button}
          type="button"
          id={id}
          role="combobox"
          aria-haspopup="listbox"
          aria-expanded="false"
          aria-controls={`${id}-list`}
          aria-labelledby={`${id}-name`}
          aria-describedby={hint ? `${id}-hint` : undefined}
          className="realm-input realm-input--field realm-select"
          disabled={disabled}
        >
          <span>{options[chosenIndex({ options, value })]?.label}</span>
          <span aria-hidden="true">{widest}</span>
        </button>
        {options.some(({ icon }) => icon) && (
          // Taken over by the list as well
          <span hidden data-option-icons="">
            {options.map(({ value, icon }) => (
              <span key={value} className="realm-select-list__icon" data-value={value}>
                {icon && <Icon name={icon} />}
              </span>
            ))}
          </span>
        )}
        {options.length >= SEARCH_FROM && (
          // Taken over by the list, which is built without React
          <span hidden>
            <Icon name="search" className="realm-search__icon" />
          </span>
        )}
      </div>
      {hint && (
        <p id={`${id}-hint`} className="text-2xs text-fg-muted">
          {hint}
        </p>
      )}
    </div>
  );
}
