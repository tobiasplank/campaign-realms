/**
 * SegmentedControl: React counterpart of SegmentedControl.astro
 * (same .realm-segmented styling), controlled via value / onChange.
 */
import Icon, { type IconName } from './Icon';
import { chooseByArrow } from '../../lib/ui/choice-group';

interface SegmentOption<T> {
  value: T;
  label: string;
  icon?: IconName;
  /** The icon alone is seen; the label is its name and hint */
  iconOnly?: boolean;
  disabled?: boolean;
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
          disabled={option.disabled}
          title={option.iconOnly ? option.label : undefined}
          onClick={() => onChange(option.value)}
          onKeyDown={chooseByArrow}
        >
          {option.icon && <Icon name={option.icon} size={option.iconOnly ? '1.375rem' : undefined} className={option.iconOnly ? 'inline-block' : 'mr-1.5 inline-block align-[-0.2em]'} />}
          {option.iconOnly ? <span className="sr-only">{option.label}</span> : option.label}
        </button>
      ))}
    </div>
  );
}
