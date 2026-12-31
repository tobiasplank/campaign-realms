/**
 * StepSlider: a painted line of whole steps that is dragged from left to right
 * (e.g. hit dice to spend). Steps below `min` are locked: they show hatched as
 * already used and the line can't be dragged back over them. Pointer, touch
 * and keyboard (arrows, Home, End) work; styled by step-slider.css.
 */
import { useRef, type KeyboardEvent, type PointerEvent } from 'react';
import '../../styles/step-slider.css';

interface StepSliderProps {
  value: number;
  /** Lowest value that can be chosen; the steps below are locked */
  min?: number;
  max: number;
  onChange: (value: number) => void;
  label: string;
  /** Read out by screen readers instead of the number */
  valueText?: string;
  disabled?: boolean;
  className?: string;
}

export default function StepSlider({ value, min = 0, max, onChange, label, valueText, disabled = false, className }: StepSliderProps) {
  const trackRef = useRef<HTMLSpanElement>(null);
  const locked = disabled || min >= max;
  const share = (steps: number) => `${max > 0 ? (steps / max) * 100 : 0}%`;
  const clamp = (next: number) => Math.min(max, Math.max(min, next));
  const set = (next: number) => {
    const clamped = clamp(next);
    if (clamped !== value) onChange(clamped);
  };

  const fromPointer = (event: PointerEvent<HTMLDivElement>) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return;
    set(Math.round(((event.clientX - rect.left) / rect.width) * max));
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (locked) return;
    const keys: Record<string, number> = {
      ArrowRight: value + 1,
      ArrowUp: value + 1,
      ArrowLeft: value - 1,
      ArrowDown: value - 1,
      Home: min,
      End: max,
    };
    if (!(event.key in keys)) return;
    event.preventDefault();
    set(keys[event.key]);
  };

  return (
    <div
      role="slider"
      tabIndex={locked ? -1 : 0}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={valueText}
      aria-disabled={locked || undefined}
      // Nothing of the line is drawn yet: the handle says where to begin
      data-start={value === min || undefined}
      className={['realm-step-slider', className].filter(Boolean).join(' ')}
      onKeyDown={onKeyDown}
      onPointerDown={(event) => {
        if (locked || event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        event.currentTarget.focus();
        fromPointer(event);
      }}
      onPointerMove={(event) => {
        if (!locked && event.currentTarget.hasPointerCapture(event.pointerId)) fromPointer(event);
      }}
    >
      <span ref={trackRef} className="realm-step-slider__track">
        <span className="realm-step-slider__chosen" style={{ width: share(value) }} />
        {min > 0 && <span className="realm-step-slider__locked" style={{ width: share(min) }} />}
      </span>
      <span className="realm-step-slider__thumb" style={{ left: share(value) }} />
    </div>
  );
}
