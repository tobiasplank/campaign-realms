/**
 * Hit points as one brush stroke (redesign, stage 6): red for the hit points,
 * gold for temporary ones, dark for what is missing. A change shows what is
 * lost in a pale red and what is gained in a light red before the stroke
 * follows; gold only ever means temporary hit points. Styles in play.css.
 */
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import '../../styles/play.css';

/** How long a change stays marked */
const MARK_MS = 1400;

export default function HitPointBar({
  hp,
  max,
  temp = 0,
  before,
  tempValue,
  children,
}: {
  hp: number;
  max: number;
  temp?: number;
  /** The value before a change that is being entered; `hp` is the one after it */
  before?: number;
  /** Upon the gold, while there are temporary hit points */
  tempValue?: ReactNode;
  /** Upon the red: the value */
  children: ReactNode;
}) {
  // A change that just happened: its start stays marked, also when more follow at once
  const [seen, setSeen] = useState(hp);
  const [from, setFrom] = useState<number | null>(null);
  if (hp !== seen) {
    setSeen(hp);
    if (from === null) setFrom(seen);
  }
  useEffect(() => {
    if (from === null) return;
    const timer = window.setTimeout(() => setFrom(null), MARK_MS);
    return () => window.clearTimeout(timer);
  }, [from, hp]);

  const start = before ?? from ?? hp;
  // Temporary hit points can reach past the maximum: the stroke then stands for all of them
  const whole = Math.max(1, max, Math.max(hp, start) + temp);
  const share = (value: number) => `${Math.round((Math.max(0, value) / whole) * 1000) / 10}%`;
  return (
    <div className="realm-hp-bar" data-temp={temp > 0 || undefined} style={{ '--hp': share(Math.min(hp, start)), '--hp-mark': share(Math.max(hp, start)), '--hp-temp': share(temp), '--hp-digits': `${hp}${max}`.length } as CSSProperties}>
      <span className="realm-hp-bar__stroke" aria-hidden="true">
        {temp > 0 && <span className="realm-hp-bar__layer realm-hp-bar__layer--temp" />}
        {start !== hp && <span className={`realm-hp-bar__layer realm-hp-bar__layer--${start < hp ? 'gain' : 'loss'}`} />}
        {(hp > 0 || start > 0) && <span className="realm-hp-bar__layer" data-empty={Math.min(hp, start) <= 0 || undefined} />}
      </span>
      <span className="realm-hp-bar__text">{children}</span>
      {temp > 0 && tempValue && <span className="realm-hp-bar__temp">{tempValue}</span>}
    </div>
  );
}
