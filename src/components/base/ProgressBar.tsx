/**
 * ProgressBar: thin bar with a label above it (left) and an optional value
 * on the right, for React islands. Colors come from the --realm-progress-*
 * tokens in global.css; a full bar glows in the accent color.
 */
import type { CSSProperties, ReactNode } from 'react';

interface ProgressBarProps {
  value: number;
  max: number;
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

export default function ProgressBar({ value, max, label, caption, aside, valueText, className = '' }: ProgressBarProps) {
  const safeMax = max > 0 ? max : 1;
  const ratio = Math.min(1, Math.max(0, value / safeMax));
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
        className={`realm-progress${complete ? ' realm-progress--complete' : ''}`}
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={safeMax}
        aria-valuenow={Math.min(safeMax, Math.max(0, value))}
        {...(valueText ? { 'aria-valuetext': valueText } : {})}
      >
        <div className="realm-progress__fill" style={{ '--realm-progress-value': `${ratio * 100}%` } as CSSProperties} />
      </div>
    </div>
  );
}
