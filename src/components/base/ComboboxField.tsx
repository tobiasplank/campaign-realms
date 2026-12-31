/**
 * ComboboxField: picks several values from a known list (phase F7), e.g.
 * damage types, conditions, languages or gear of a stat block. Selected
 * values show as removable chips; typing filters the list (SearchField).
 * With `create`, a value that is not in the list can be created elsewhere
 * (the content wizard with a return to this one). With `single`, it picks
 * one value from a long list (an item of about 500): the field shows the
 * chosen name, focus opens the list and a pick replaces the value.
 */
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { opensAbove } from '../../lib/ui/listSide';
import Icon from './Icon';
import SearchField from './SearchField';

export interface ComboboxOption {
  value: string;
  label: string;
}

interface ComboboxFieldProps {
  label: string;
  options: readonly ComboboxOption[];
  value: readonly string[];
  onChange: (value: string[]) => void;
  /** Label of the selected values that are not among the options (older revisions) */
  labelOf?: (value: string) => string | null;
  /** Accessible label of the filter input */
  searchLabel: string;
  placeholder?: string;
  clearLabel: string;
  /** Accessible label of a chip's remove button; `{name}` is replaced (not used with `single`) */
  removeLabel?: string;
  noMatches: string;
  hint?: string;
  max?: number;
  /** "Create '{name}'" below the matches; gets the typed text */
  create?: { label: string; onCreate: (query: string) => void };
  /** One value: no chips, the input shows the chosen name and a pick replaces it */
  single?: boolean;
  className?: string;
}

/** Case and accent insensitive form for filtering */
const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

/** Everything around the field that cuts off or scrolls what reaches over its edge */
function areasAround(field: HTMLElement): DOMRect[] {
  const areas: DOMRect[] = [];
  for (let area = field.parentElement; area && area !== document.body; area = area.parentElement) {
    if (getComputedStyle(area).overflowY !== 'visible') areas.push(area.getBoundingClientRect());
  }
  return areas;
}

export default function ComboboxField({
  label,
  options,
  value,
  onChange,
  labelOf,
  searchLabel,
  placeholder,
  clearLabel,
  removeLabel,
  noMatches,
  hint,
  max,
  create,
  single = false,
  className,
}: ComboboxFieldProps) {
  const id = useId();
  const listId = `${id}-list`;
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [above, setAbove] = useState(false);
  const closeTimer = useRef<number | null>(null);
  const list = useRef<HTMLUListElement>(null);

  const selected = useMemo(() => new Set(value), [value]);
  const matches = useMemo(() => {
    const folded = fold(query.trim());
    return options.filter((option) => (single || !selected.has(option.value)) && (!folded || fold(option.label).includes(folded))).slice(0, 50);
  }, [options, selected, query, single]);
  const full = !single && max !== undefined && value.length >= max;
  const canCreate = Boolean(create && query.trim());
  const count = matches.length + (canCreate ? 1 : 0);
  const expanded = open && !full && (count > 0 || query.trim() !== '');

  // Asked once per opening, for the longest list, so typing never makes it jump
  useLayoutEffect(() => {
    const field = list.current?.parentElement;
    if (!expanded || !list.current || !field) return;
    const height = parseFloat(getComputedStyle(list.current).maxHeight) + 8;
    setAbove(opensAbove(field.getBoundingClientRect(), height, { top: 0, bottom: window.innerHeight }, areasAround(field)));
  }, [expanded]);

  const labelFor = (entry: string) => options.find((option) => option.value === entry)?.label ?? labelOf?.(entry) ?? entry;
  const add = (entry: string) => {
    onChange(single ? [entry] : [...value, entry]);
    if (single) setOpen(false);
    setQuery('');
    setActive(0);
  };
  const choose = (index: number) => {
    if (index < matches.length) add(matches[index].value);
    else if (canCreate && create) {
      create.onCreate(query.trim());
      // What was made is the value now
      if (single) {
        setQuery('');
        setOpen(false);
      }
    }
  };

  return (
    <fieldset className={`space-y-1.5${className ? ` ${className}` : ''}`} data-choice={value.join()}>
      <legend className="realm-field-label">{label}</legend>
      {!single && value.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {value.map((entry) => {
            const name = labelFor(entry);
            return (
              <li key={entry} className="realm-chip">
                {name}
                <button
                  type="button"
                  className="realm-chip__remove"
                  aria-label={(removeLabel ?? '{name}').replace('{name}', name)}
                  onClick={() => onChange(value.filter((other) => other !== entry))}
                >
                  <Icon name="close" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {!full && (
        <div className="relative">
          <SearchField
            label={searchLabel}
            hideLabel
            // Single: the chosen name rests in the field; while typing it is the placeholder
            value={single && !open ? (value[0] ? labelFor(value[0]) : '') : query}
            placeholder={single && value[0] ? labelFor(value[0]) : placeholder}
            clearLabel={clearLabel}
            onChange={(next) => {
              setQuery(next);
              setActive(0);
              setOpen(true);
            }}
            combobox={{ listId, expanded, activeId: expanded && count > 0 ? `${id}-option-${active}` : undefined }}
            onFocus={() => {
              if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
              if (single && !open) setQuery('');
              setOpen(true);
            }}
            // Clicks on an option land after the blur
            onBlur={() => {
              closeTimer.current = window.setTimeout(() => setOpen(false), 150);
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                setOpen(true);
                setActive((current) => (count === 0 ? 0 : (current + 1) % count));
              } else if (event.key === 'ArrowUp') {
                event.preventDefault();
                setActive((current) => (count === 0 ? 0 : (current - 1 + count) % count));
              } else if (event.key === 'Enter' && expanded && count > 0) {
                event.preventDefault();
                choose(Math.min(active, count - 1));
              } else if (event.key === 'Escape' && open) {
                event.preventDefault();
                setOpen(false);
              }
            }}
          />
          {expanded && (
            <ul ref={list} id={listId} role="listbox" aria-label={label} className={`realm-listbox absolute z-20 max-h-64 w-full overflow-auto rounded-xl py-1 ${above ? 'bottom-full mb-1' : 'mt-1'}`}>
              {matches.map((option, index) => (
                // eslint-disable-next-line jsx-a11y-x/click-events-have-key-events -- the input drives the options with arrow keys and Enter (aria-activedescendant)
                <li
                  key={option.value}
                  id={`${id}-option-${index}`}
                  role="option"
                  aria-selected={index === active}
                  className={`cursor-pointer px-3 py-1.5 text-sm text-fg ${index === active ? 'bg-surface-hover' : ''}`}
                  onMouseEnter={() => setActive(index)}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => choose(index)}
                >
                  {option.label}
                </li>
              ))}
              {matches.length === 0 && <li className="px-3 py-1.5 text-xs text-fg-muted">{noMatches}</li>}
              {canCreate && create && (
                // eslint-disable-next-line jsx-a11y-x/click-events-have-key-events -- the input drives the options with arrow keys and Enter (aria-activedescendant)
                <li
                  id={`${id}-option-${matches.length}`}
                  role="option"
                  aria-selected={active === matches.length}
                  className={`flex cursor-pointer items-center gap-2 border-t border-line-subtle px-3 py-1.5 text-sm text-accent ${active === matches.length ? 'bg-surface-hover' : ''}`}
                  onMouseEnter={() => setActive(matches.length)}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => choose(matches.length)}
                >
                  <Icon name="plus" />
                  {create.label.replace('{name}', query.trim())}
                </li>
              )}
            </ul>
          )}
        </div>
      )}
      {hint && <p className="text-2xs text-fg-muted">{hint}</p>}
    </fieldset>
  );
}
