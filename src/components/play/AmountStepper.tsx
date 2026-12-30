/**
 * One large amount in a window (hit points, later experience): typed (right
 * away with a keyboard) or changed with minus and plus (redesign, stage 6). Empty means
 * nothing entered yet.
 */
import { useEffect, useRef } from 'react';
import Icon from '../base/Icon';
import '../../styles/play.css';

export default function AmountStepper({
  value,
  onChange,
  onEnter,
  min = 1,
  max,
  label,
  downLabel,
  upLabel,
}: {
  value: number | null;
  onChange: (value: number | null) => void;
  onEnter?: () => void;
  min?: number;
  max: number;
  label: string;
  downLabel: string;
  upLabel: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  // Typing works right away once the window stands; on touch screens the keyboard would cover it
  useEffect(() => {
    if (!window.matchMedia('(hover: hover)').matches) return;
    const frame = requestAnimationFrame(() => input.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, []);
  const step = (by: number) => onChange(Math.min(max, Math.max(min, (value ?? 0) + by)));
  return (
    <div className="flex items-center justify-center gap-5">
      <button type="button" className="realm-amount-step" aria-label={downLabel} disabled={value === null || value <= min} onClick={() => step(-1)}>
        <Icon name="minus" />
      </button>
      <input
        ref={input}
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        maxLength={String(max).length}
        className="realm-input realm-num realm-amount-value"
        aria-label={label}
        value={value ?? ''}
        placeholder="0"
        onFocus={(event) => event.target.select()}
        onChange={(event) => {
          const digits = event.target.value.replace(/[^0-9]/g, '');
          onChange(digits === '' ? null : Math.min(max, Number(digits)));
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            onEnter?.();
          } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault();
            step(event.key === 'ArrowUp' ? 1 : -1);
          }
        }}
      />
      <button type="button" className="realm-amount-step" aria-label={upLabel} disabled={value !== null && value >= max} onClick={() => step(1)}>
        <Icon name="plus" />
      </button>
    </div>
  );
}
