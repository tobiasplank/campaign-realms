/**
 * ProgressBar: thin bar with a label above it (left) and an optional value
 * on the right, for React islands. Colors come from the --realm-progress-*
 * tokens in global.css; a full bar glows in the accent color. With `before`
 * it shows a change: what comes on top in gold, what goes away hatched.
 */
import type { CSSProperties, ReactNode } from 'react';

interface ProgressBarProps {
  value: number;
  max: number;
  /** The value before a change that is being entered; `value` is the one after it */
  before?: number;
  /** Accessible name of the bar */
  label: string;
  /** Text on the left above the bar (e.g. "2,450 / 2,700 XP") */
  caption?: ReactNode;
  /** Text on the right above the bar (e.g. "Level 4") */
  aside?: ReactNode;
  /** Spoken value, when the numbers alone don't say it */
  valueText?: string;
  className?: string;
}

export default function ProgressBar({ value, max, before, label, caption, aside, valueText, className = '' }: ProgressBarProps) {
  const safeMax = max > 0 ? max : 1;
  const share = (amount: number) => Math.min(1, Math.max(0, amount / safeMax));
  const ratio = share(value);
  const start = before === undefined ? ratio : share(before);
  const complete = ratio >= 1;
  return (
    <div className={`space-y-1 ${className}`}>
      {(caption || aside) && (
        <div className="flex items-baseline justify-between gap-3 text-2xs text-fg-muted">
          <span>{caption}</span>
          {aside && <span className={complete ? 'text-accent font-semibold' : undefined}>{aside}</span>}
        </div>
      )}
      <div
        className={`realm-progress${before !== undefined ? ' realm-progress--change' : ''}${complete ? ' realm-progress--complete' : ''}`}
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={safeMax}
        aria-valuenow={Math.min(safeMax, Math.max(0, value))}
        {...(valueText ? { 'aria-valuetext': valueText } : {})}
      >
        {before !== undefined && <div className="realm-progress__change" data-less={start > ratio ? 'true' : undefined} style={{ '--realm-progress-value': `${Math.max(start, ratio) * 100}%` } as CSSProperties} />}
        <div className="realm-progress__fill" style={{ '--realm-progress-value': `${Math.min(start, ratio) * 100}%` } as CSSProperties} />
      </div>
    </div>
  );
}
