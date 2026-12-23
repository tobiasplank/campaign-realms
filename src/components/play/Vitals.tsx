/**
 * The vital values of the sheet head (phase F2): Armor Class as a coat of
 * arms, hit points as a potion (dark red, temporary hit points as a gold
 * layer on top) and the small values as capsules. Shapes are inline SVG so
 * they follow the theme tokens; the styles live in global.css (`.realm-shield`,
 * `.realm-potion`, `.realm-capsule`).
 */
import { useEffect, useId, useState, type ReactNode } from 'react';
import Icon from '../base/Icon';
import type { IconName } from '../../lib/icons/registry.generated';
import '../../styles/play.css';
import '../../styles/sheet.css';

/** A number that edits in place: applies while typing, arrows step it */
export function InlineNumber({
  value,
  limit,
  onChange,
  disabled = false,
  label,
  className,
}: {
  value: number;
  limit: number;
  onChange: (value: number) => void;
  disabled?: boolean;
  label: string;
  className?: string;
}) {
  const [text, setText] = useState<string | null>(null);
  const apply = (next: number) => onChange(Math.min(limit, Math.max(0, next)));
  return (
    <input
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      maxLength={4}
      disabled={disabled}
      aria-label={label}
      className={className}
      style={{ width: `${Math.max((text ?? String(value)).length, 1) + 0.4}ch` }}
      value={text ?? String(value)}
      onFocus={(event) => {
        setText(String(value));
        event.target.select();
      }}
      onChange={(event) => {
        const next = event.target.value.replace(/[^0-9]/g, '');
        setText(next);
        if (next !== '') apply(Number(next));
      }}
      onBlur={() => setText(null)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur();
        else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          event.preventDefault();
          const next = Math.min(limit, Math.max(0, value + (event.key === 'ArrowUp' ? 1 : -1)));
          setText(String(next));
          apply(next);
        }
      }}
    />
  );
}

/** Armor Class in a coat of arms */
export function ArmorShield({ value, short, label }: { value: number; short: string; label: string }) {
  return (
    <div className="realm-shield" role="img" aria-label={`${label} ${value}`}>
      <svg className="realm-shield__shape" viewBox="0 0 100 116" aria-hidden="true">
        <path className="realm-shield__body" d="M50 4 L92 16 V52 C92 82 74 100 50 112 C26 100 8 82 8 52 V16 Z" />
        <path className="realm-shield__inner" d="M50 12 L84 22 V52 C84 77 69 92 50 103 C31 92 16 77 16 52 V22 Z" />
      </svg>
      <span className="realm-shield__text" aria-hidden="true">
        <span className="realm-shield__short">{short}</span>
        <span className="realm-shield__value realm-num">{value}</span>
      </span>
    </div>
  );
}

/**
 * Hit points in a round flask. The liquid shows current of maximum hit
 * points; temporary hit points lie on it as a gold layer (their share of the
 * maximum, at most the empty part of the flask).
 */
export function HitPointPotion({
  hp,
  max,
  temp,
  value,
  tempValue,
  label,
}: {
  hp: number;
  max: number;
  temp: number;
  /** The current value (an InlineNumber when editable) */
  value: ReactNode;
  /** Temporary hit points as a gold badge; shown when there are some */
  tempValue?: ReactNode;
  label: string;
}) {
  const id = useId().replace(/:/g, '');
  const ratio = max > 0 ? Math.min(1, Math.max(0, hp / max)) : 0;
  const tempRatio = max > 0 ? Math.min(1 - ratio, temp / max) : 0;
  // Bulb: circle at (50, 74) with radius 38 inside the glass. The liquid is
  // drawn full and shifted down, so a change sinks or rises smoothly (F4).
  const top = 36;
  const height = 76;
  const drop = height * (1 - ratio);
  // A change of hit points floats its difference up and sloshes the surface
  const [seen, setSeen] = useState(hp);
  const [change, setChange] = useState<{ delta: number; key: number } | null>(null);
  if (hp !== seen) {
    setSeen(hp);
    setChange({ delta: hp - seen, key: (change?.key ?? 0) + 1 });
  }
  useEffect(() => {
    if (!change) return;
    const timer = window.setTimeout(() => setChange(null), 1600);
    return () => window.clearTimeout(timer);
  }, [change]);
  return (
    <div className={`realm-potion${hp === 0 ? ' realm-potion--empty' : ''}`}>
      <svg className="realm-potion__shape" viewBox="0 0 100 120" aria-hidden="true">
        <defs>
          <clipPath id={`${id}-bulb`}>
            <circle cx="50" cy="74" r="38" />
          </clipPath>
          <linearGradient id={`${id}-liquid`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" className="realm-potion__stop-top" />
            <stop offset="1" className="realm-potion__stop-bottom" />
          </linearGradient>
        </defs>
        <rect className="realm-potion__neck" x="40" y="12" width="20" height="26" rx="2" />
        <circle className="realm-potion__glass" cx="50" cy="74" r="40" />
        <g clipPath={`url(#${id}-bulb)`}>
          <g className="realm-potion__level" style={{ transform: `translateY(${drop}px)` }}>
            {tempRatio > 0 && <rect className="realm-potion__temp" x="0" y={top - height * tempRatio} width="100" height={height * tempRatio + 1} />}
            <rect className="realm-potion__liquid" x="0" y={top} width="100" height={height + 2} fill={`url(#${id}-liquid)`} />
            {ratio > 0 && ratio < 1 && (
              <path key={change?.key ?? 0} className={`realm-potion__surface${change ? ' realm-potion__surface--slosh' : ''}`} d={`M-50 ${top} Q-25 ${top - 2.5} 0 ${top} T50 ${top} T100 ${top} T150 ${top}`} />
            )}
          </g>
        </g>
        <circle className="realm-potion__rim" cx="50" cy="74" r="40" />
        <path className="realm-potion__shine" d="M26 60 A28 28 0 0 1 40 44" />
        <rect className="realm-potion__cork" x="36" y="4" width="28" height="9" rx="2.5" />
      </svg>
      {change && (
        <span key={change.key} className={`realm-potion__delta realm-num ${change.delta < 0 ? 'realm-potion__delta--loss' : 'realm-potion__delta--gain'}`} aria-hidden="true">
          {change.delta > 0 ? `+${change.delta}` : `−${-change.delta}`}
        </span>
      )}
      <span className="realm-potion__text">
        <span className="realm-potion__value realm-num">{value}</span>
        <span className="realm-potion__max realm-num" aria-hidden="true">/ {max}</span>
      </span>
      <span className="sr-only">{label}</span>
      {temp > 0 && tempValue && <span className="realm-potion__badge">{tempValue}</span>}
    </div>
  );
}

/** A small value with its icon, as a capsule; a button when `onClick` is given */
export function StatCapsule({
  icon,
  value,
  label,
  onClick,
  ariaLabel,
  tone,
}: {
  icon: IconName;
  value: string;
  label: string;
  onClick?: () => void;
  ariaLabel?: string;
  tone?: 'warning';
}) {
  const body = (
    <>
      <span className="realm-capsule__icon" aria-hidden="true">
        <Icon name={icon} />
      </span>
      <span className="min-w-0">
        <span className={`realm-capsule__value realm-num${tone === 'warning' ? ' text-warning' : ''}`}>{value}</span>
        <span className="realm-capsule__label">{label}</span>
      </span>
    </>
  );
  return onClick ? (
    <button type="button" className="realm-capsule realm-capsule--action" aria-label={ariaLabel} onClick={onClick}>
      {body}
    </button>
  ) : (
    <div className="realm-capsule">{body}</div>
  );
}
