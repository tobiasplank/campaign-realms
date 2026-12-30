/**
 * The bar at the very top of the page while the running session has a planned
 * end (phase S): runs empty from right to left and turns from green over gold
 * to red. The browser runs one CSS animation (session-clock.late.css); this
 * part sets its duration and delay, and where it stands with reduced motion.
 */
import { useMemo, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { barStep, barTone, type TimerState } from '../../../lib/campaign/sessionTimer';

interface SessionProgressProps {
  startedAt: string;
  plannedEndAt: string;
  state: TimerState;
  label: string;
  /** The time left in words */
  text: string;
}

export default function SessionProgress({ startedAt, plannedEndAt, state, label, text }: SessionProgressProps) {
  const schedule = useMemo(
    () => ({
      '--realm-session-duration': `${state.durationMs}ms`,
      '--realm-session-delay': `${-Math.max(Date.now() - Date.parse(startedAt), 0)}ms`,
    }),
    [startedAt, state.durationMs],
  );
  return createPortal(
    <div
      // A changed end starts the animation again with the new numbers
      key={plannedEndAt}
      className="realm-session-bar"
      data-overdue={state.overdue || undefined}
      data-tone={barTone(state.remaining)}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(state.remaining * 100)}
      aria-valuetext={text}
      style={{ ...schedule, '--realm-session-left': String(barStep(state.remaining)) } as CSSProperties}
    >
      <div className="realm-session-bar__fill" />
    </div>,
    document.body,
  );
}
