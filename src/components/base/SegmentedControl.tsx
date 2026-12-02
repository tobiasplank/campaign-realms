/**
 * SegmentedControl: React counterpart of SegmentedControl.astro
 * (same .realm-segmented styling), controlled via value / onChange.
 */
interface SegmentOption<T> {
  value: T;
  label: string;
}

interface SegmentedControlProps<T> {
  options: SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  label?: string;
  className?: string;
}

export default function SegmentedControl<T extends string | number | null>({
  options,
  value,
  onChange,
  label,
  className,
}: SegmentedControlProps<T>) {
  return (
    <div className={className ? `realm-segmented ${className}` : 'realm-segmented'} role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <button
          key={String(option.value)}
          type="button"
          role="radio"
          className="realm-segmented__option"
          aria-checked={option.value === value ? 'true' : 'false'}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
