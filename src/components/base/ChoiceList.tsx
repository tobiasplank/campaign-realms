/**
 * One choice out of a few, each with a line that explains it: native radio
 * buttons, so arrow keys and screen readers work as everywhere. Looks:
 * `.realm-choice` in global.css.
 */
import { useId } from 'react';

export interface Choice<Value extends string> {
  value: Value;
  label: string;
  description: string;
  /** A word beside the label, such as "Recommended" */
  mark?: string;
  /** Can't be chosen; the description says why */
  disabled?: boolean;
}

interface ChoiceListProps<Value extends string> {
  /** Names the group for screen readers */
  label: string;
  choices: readonly Choice<Value>[];
  value: Value;
  onChange: (value: Value) => void;
}

export default function ChoiceList<Value extends string>({ label, choices, value, onChange }: ChoiceListProps<Value>) {
  const id = useId();
  return (
    <fieldset className="realm-choice">
      <legend className="sr-only">{label}</legend>
      {choices.map((choice, index) => (
        <label key={choice.value} className={`realm-choice__row${choice.disabled ? ' realm-choice__row--disabled' : ''}`}>
          <input
            type="radio"
            className="realm-choice__input"
            name={id}
            value={choice.value}
            checked={choice.value === value}
            disabled={choice.disabled}
            aria-describedby={`${id}-${index}`}
            onChange={() => onChange(choice.value)}
          />
          <span className="realm-choice__dot" aria-hidden="true" />
          <span className="realm-choice__label">
            {choice.label}
            {choice.mark && <span className="realm-choice__mark"> {choice.mark}</span>}
          </span>
          <span id={`${id}-${index}`} className="realm-choice__description">
            {choice.description}
          </span>
        </label>
      ))}
    </fieldset>
  );
}
