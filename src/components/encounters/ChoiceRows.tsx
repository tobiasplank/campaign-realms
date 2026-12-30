/**
 * One of several answers in the windows of a fight, each a row with a circle,
 * its name and what it means (redesign, stage 7).
 */
import { chooseByArrow } from '../../lib/ui/choice-group';
import '../../styles/fight.css';

interface ChoiceRowsProps<T extends string> {
  label: string;
  /** null: none yet */
  value: T | null;
  options: readonly { value: T; label: string; hint?: string }[];
  disabled?: boolean;
  onChange: (value: T) => void;
}

export default function ChoiceRows<T extends string>({ label, value, options, disabled = false, onChange }: ChoiceRowsProps<T>) {
  return (
    <div role="radiogroup" aria-label={label} className="realm-surface realm-list-rule realm-picture-rows">
      {options.map((option) => (
        <div key={option.value}>
          <button type="button" role="radio" aria-checked={value === option.value} disabled={disabled} className="realm-picture-rows__link realm-fight-target" onKeyDown={chooseByArrow} onClick={() => value !== option.value && onChange(option.value)}>
            <span className="realm-fight-mark" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="realm-picture-rows__name">{option.label}</span>
              {option.hint && <span className="realm-picture-rows__detail">{option.hint}</span>}
            </span>
          </button>
        </div>
      ))}
    </div>
  );
}
