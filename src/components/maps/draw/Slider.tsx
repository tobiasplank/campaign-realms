/** A slider over a few chosen values, with its name and value above it (plan 20261224_plan_map_drawing.md, step 6). */
import StepSlider from '../../base/StepSlider';

interface SliderProps {
  label: string;
  steps: readonly number[];
  value: number;
  text: (value: number) => string;
  onChange: (value: number) => void;
}

export default function Slider({ label, steps, value, text, onChange }: SliderProps) {
  const at = steps.reduce((best, step, index) => (Math.abs(step - value) < Math.abs(steps[best] - value) ? index : best), 0);
  return (
    <div>
      <p className="mb-1.5 flex justify-between text-sm">
        <span className="font-semibold text-fg-secondary">{label}</span>
        <span className="text-fg-muted tabular-nums">{text(value)}</span>
      </p>
      <StepSlider label={label} max={steps.length - 1} value={at} valueText={text(value)} onChange={(index) => onChange(steps[index])} />
    </div>
  );
}
