/**
 * Checkboxes for a subset of a fixed list (content wizard: character options
 * and their mechanics).
 */
import Checkbox from '../../base/Checkbox';

/** Checkboxes for a subset of a fixed list */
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
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium text-fg">{legend}</legend>
      {hint && <p className="text-2xs text-fg-faint">{hint}</p>}
      <div className={`grid gap-2 grid-cols-2 ${columns === 3 ? 'sm:grid-cols-3' : ''}`}>
        {options.map((option) => (
          <Checkbox
            key={option.value}
            checked={values.includes(option.value)}
            label={option.label}
            onChange={(on) => onChange(order.filter((value) => (value === option.value ? on : values.includes(value))))}
          />
        ))}
      </div>
    </fieldset>
  );
}
