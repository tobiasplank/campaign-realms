/**
 * Fields for a time: two large digits for a length, or a time of day on a
 * clock dial (hour, then minute). Shared by the start of a session
 * (SessionStartDialog.tsx) and the rest of the group (rests/RestSetting.tsx).
 */
import { useRef, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import '../../../styles/campaign.css';

export type DialPart = 'hour' | 'minute';

const pad = (value: number) => String(value).padStart(2, '0');

/** Two digits, clamped to 0..max; empty while typing */
const parseDigits = (raw: string, max: number): number | null => {
  const digits = raw.replace(/\D/g, '').slice(0, 2);
  return digits === '' ? null : Math.min(Number(digits), max);
};

export function DigitField({ label, value, max, onChange }: { label: string; value: number | null; max: number; onChange: (value: number | null) => void }) {
  return (
    <label className="flex flex-col items-center gap-1.5">
      <input
        className="realm-input realm-time-digits font-serif"
        inputMode="numeric"
        autoComplete="off"
        maxLength={2}
        value={value === null ? '' : pad(value)}
        onChange={(event) => onChange(parseDigits(event.target.value, max))}
        onFocus={(event) => event.target.select()}
        aria-label={label}
      />
      <span className="text-2xs text-fg-muted">{label}</span>
    </label>
  );
}

interface ClockFieldProps {
  hour: number;
  minute: number;
  part: DialPart;
  onPart: (part: DialPart) => void;
  onChange: (hour: number, minute: number) => void;
  labels: { clockLabel: string; hour: string; minute: string; clockHours: string; clockMinutes: string };
}

export function ClockField({ hour, minute, part, onPart, onChange, labels: t }: ClockFieldProps) {
  const hint = part === 'hour' ? t.clockHours : t.clockMinutes;
  return (
    <>
      <div className="flex items-center justify-center gap-2" role="group" aria-label={t.clockLabel}>
        <button type="button" className="realm-time-part realm-surface font-serif" aria-pressed={part === 'hour'} aria-label={t.hour} onClick={() => onPart('hour')}>
          {pad(hour)}
        </button>
        <span className="font-serif text-4xl text-fg" aria-hidden="true">
          :
        </span>
        <button type="button" className="realm-time-part realm-surface font-serif" aria-pressed={part === 'minute'} aria-label={t.minute} onClick={() => onPart('minute')}>
          {pad(minute)}
        </button>
      </div>
      <p className="text-center text-2xs text-fg-muted">{hint}</p>
      <ClockDial part={part} hour={hour} minute={minute} label={hint} onChange={(value) => (part === 'hour' ? onChange(value, minute) : onChange(hour, value))} onHourDone={() => onPart('minute')} />
    </>
  );
}

/** Position on the dial for a step out of `steps`, 0 at the top, clockwise; radius in percent of the dial */
function dialPosition(step: number, steps: number, radius: number) {
  const angle = (step / steps) * 2 * Math.PI;
  return { left: `${50 + radius * Math.sin(angle)}%`, top: `${50 - radius * Math.cos(angle)}%` };
}

/** Outer ring 1 to 12 (12 at the top), inner ring 13 to 23 and 00 at the top */
const hourRadius = (hour: number) => (hour >= 1 && hour <= 12 ? 40 : 26);
const OUTER = 40;
const INNER = 26;
const MINUTE_RADIUS = 40;

interface ClockDialProps {
  part: DialPart;
  hour: number;
  minute: number;
  label: string;
  onChange: (value: number) => void;
  /** The pointer was released after choosing an hour */
  onHourDone: () => void;
}

function ClockDial({ part, hour, minute, label, onChange, onHourDone }: ClockDialProps) {
  const dial = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  const valueAt = (event: ReactPointerEvent<HTMLDivElement>): number | null => {
    const box = dial.current?.getBoundingClientRect();
    if (!box) return null;
    const x = event.clientX - box.left - box.width / 2;
    const y = event.clientY - box.top - box.height / 2;
    // Angle from the top, clockwise, 0 to 1
    const turn = ((Math.atan2(x, -y) / (2 * Math.PI)) + 1) % 1;
    if (part === 'minute') return Math.round(turn * 60) % 60;
    const distance = (Math.hypot(x, y) / (box.width / 2)) * 50;
    const step = Math.round(turn * 12) % 12;
    const inner = distance < (OUTER + INNER) / 2;
    if (inner) return step === 0 ? 0 : step + 12;
    return step === 0 ? 12 : step;
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    dragging.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    const value = valueAt(event);
    if (value !== null) onChange(value);
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return;
    const value = valueAt(event);
    if (value !== null) onChange(value);
  };
  const onPointerUp = () => {
    if (!dragging.current) return;
    dragging.current = false;
    if (part === 'hour') onHourDone();
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const steps = part === 'hour' ? 24 : 60;
    const current = part === 'hour' ? hour : minute;
    const delta = event.key === 'ArrowUp' || event.key === 'ArrowRight' ? 1 : event.key === 'ArrowDown' || event.key === 'ArrowLeft' ? -1 : 0;
    if (delta !== 0) {
      event.preventDefault();
      onChange((current + delta + steps) % steps);
    } else if (event.key === 'Enter' && part === 'hour') {
      event.preventDefault();
      onHourDone();
    }
  };

  const value = part === 'hour' ? hour : minute;
  const handTurn = part === 'hour' ? (hour % 12) / 12 : minute / 60;
  const handLength = part === 'hour' ? hourRadius(hour) : MINUTE_RADIUS;
  const tip = part === 'hour' ? dialPosition(hour % 12, 12, hourRadius(hour)) : dialPosition(minute, 60, MINUTE_RADIUS);

  return (
    <div
      ref={dial}
      className="realm-clock"
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={part === 'hour' ? 23 : 59}
      aria-valuenow={value}
      aria-valuetext={pad(value)}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onKeyDown={onKeyDown}
    >
      <span className="realm-clock__hand" style={{ height: `${handLength}%`, transform: `rotate(${handTurn}turn)` }} aria-hidden="true" />
      <span className="realm-clock__center" aria-hidden="true" />
      <span className="realm-clock__tip" style={tip} aria-hidden="true" />
      {part === 'hour'
        ? Array.from({ length: 24 }, (_, h) => (
            <span
              key={h}
              className={h >= 1 && h <= 12 ? 'realm-clock__mark' : 'realm-clock__mark realm-clock__mark--inner'}
              data-active={h === hour ? 'true' : undefined}
              style={dialPosition(h % 12, 12, hourRadius(h))}
              aria-hidden="true"
            >
              {h === 0 ? '00' : h}
            </span>
          ))
        : Array.from({ length: 12 }, (_, i) => (
            <span key={i} className="realm-clock__mark" data-active={i * 5 === minute ? 'true' : undefined} style={dialPosition(i * 5, 60, MINUTE_RADIUS)} aria-hidden="true">
              {pad(i * 5)}
            </span>
          ))}
    </div>
  );
}
