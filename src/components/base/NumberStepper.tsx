/**
 * NumberStepper: a small integer control with minus and plus buttons
 * (starting level, ability points, repeatable options). The value is
 * announced politely to screen readers when it changes. `typeable` shows a
 * number field instead, for values that are copied from elsewhere. With
 * `remove` the minus turns into a trash can at the lowest value and takes the
 * whole thing out; a double click or a held Enter never gets that far.
 */
import { useEffect, useState } from 'react';
import { isHeldEnter } from '../../lib/ui/heldKey';
import { quickPresses } from '../../lib/ui/quickPress';
import Button from './Button';

/** One for all steppers: after a removal the next row stands where the last one was */
const isQuick = quickPresses();

interface NumberStepperProps {
  value: number;
  min: number;
  max: number;
  /** How far a press goes (default 1) */
  step?: number;
  onChange: (value: number) => void;
  /** Accessible name of the group */
  label: string;
  decreaseLabel: string;
  increaseLabel: string;
  /** Display text of the value (defaults to the number) */
  format?: (value: number) => string;
  /** The value can also be typed in (labelled with `label`) */
  typeable?: boolean;
  /** Takes out what is counted, in place of the minus at `min` */
  remove?: { label: string; onRemove: () => void };
  className?: string;
}

/** Number field that reports only whole values within the range; shows the value again on blur */
function TypedValue({ value, min, max, onChange, label }: Pick<NumberStepperProps, 'value' | 'min' | 'max' | 'onChange' | 'label'>) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  return (
    <input
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      step={1}
      aria-label={label}
      value={text}
      onChange={(event) => {
        setText(event.target.value);
        const next = Number(event.target.value);
        if (event.target.value.trim() !== '' && Number.isInteger(next) && next >= min && next <= max) onChange(next);
      }}
      onBlur={() => setText(String(value))}
      className="realm-input realm-stepper-input"
    />
  );
}

export default function NumberStepper({ value, min, max, step = 1, onChange, label, decreaseLabel, increaseLabel, format, typeable = false, remove, className }: NumberStepperProps) {
  const last = remove && value <= min;
  return (
    <div role="group" aria-label={label} className={className ? `inline-flex items-center gap-2 ${className}` : 'inline-flex items-center gap-2'}>
      {/* One button for both, so the focus stays on it when the last step turns it into the trash can */}
      <Button
        size="sm"
        variant="secondary"
        icon={last ? 'trash' : 'minus'}
        tone={last ? 'danger-hover' : undefined}
        aria-label={last ? remove.label : decreaseLabel}
        title={last ? remove.label : undefined}
        disabled={value <= min && !remove}
        onKeyDown={(event) => {
          if (last && isHeldEnter(event)) event.preventDefault();
        }}
        onClick={(event) => {
          const quick = isQuick(event);
          if (!last) onChange(Math.max(min, value - step));
          else if (!quick) remove.onRemove();
        }}
      />
      {typeable ? (
        <TypedValue value={value} min={min} max={max} onChange={onChange} label={label} />
      ) : (
        <output aria-live="polite" className="min-w-10 text-center text-sm font-semibold text-fg tabular-nums">
          {format ? format(value) : value}
        </output>
      )}
      <Button size="sm" variant="secondary" icon="plus" aria-label={increaseLabel} disabled={value >= max} onClick={() => onChange(Math.min(max, value + step))} />
    </div>
  );
}
