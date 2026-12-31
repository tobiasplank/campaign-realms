/**
 * Checkboxes for a subset of a fixed list on one surface (content wizard:
 * character options and their mechanics).
 */
import Checkbox from '../../base/Checkbox';

export default function CheckboxGroup<T extends string>({
  legend,
  hint,
  values,
  options,
  onChange,
  columns = 3,
}: {
  legend: string;
  hint?: string;
  values: readonly T[];
  options: readonly { value: T; label: string }[];
  onChange: (values: T[]) => void;
  columns?: 2 | 3;
}) {
  const order = options.map((option) => option.value);
  return (
    <fieldset>
      <legend className="realm-field-label mb-1.5">{legend}</legend>
      <div className={`realm-surface grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-x-4 gap-y-3 p-3 hyphens-auto ${columns === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
        {options.map((option) => (
          <Checkbox
            key={option.value}
            className="min-w-0 break-words"
            checked={values.includes(option.value)}
            label={option.label}
            onChange={(on) => onChange(order.filter((value) => (value === option.value ? on : values.includes(value))))}
          />
        ))}
      </div>
      {hint && <p className="mt-1.5 text-2xs text-fg-muted">{hint}</p>}
    </fieldset>
  );
}
