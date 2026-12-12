/**
 * NumberStepper: a small integer control with minus and plus buttons
 * (starting level, ability points, repeatable options). The value is
 * announced politely to screen readers when it changes.
 */
import Button from './Button';

interface NumberStepperProps {
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  /** Accessible name of the group */
  label: string;
  decreaseLabel: string;
  increaseLabel: string;
  /** Display text of the value (defaults to the number) */
  format?: (value: number) => string;
  className?: string;
}

export default function NumberStepper({ value, min, max, onChange, label, decreaseLabel, increaseLabel, format, className }: NumberStepperProps) {
  return (
    <div role="group" aria-label={label} className={className ? `inline-flex items-center gap-2 ${className}` : 'inline-flex items-center gap-2'}>
      <Button size="sm" variant="secondary" icon="minus" aria-label={decreaseLabel} disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))} />
      <output aria-live="polite" className="min-w-10 text-center text-sm font-semibold text-fg tabular-nums">
        {format ? format(value) : value}
      </output>
      <Button size="sm" variant="secondary" icon="plus" aria-label={increaseLabel} disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))} />
    </div>
  );
}
