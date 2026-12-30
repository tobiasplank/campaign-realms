/**
 * The day in the game as a painted road from midnight to midnight, with the
 * hours gone by, the present and the rest upon a strip below. A rest that
 * reaches past midnight slides the next day in.
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import Artwork from '../base/Artwork';
import Icon from '../base/Icon';
import type { TranslationDictionary } from '../../i18n/en';
import { DAY_MINUTES } from '../../lib/calendar';
import { isNight } from '../../lib/rests/dayLight';
import { clockText } from '../../lib/rests/texts';
import { formatMessage } from '../../lib/ui/format';
import { reducedMotion } from '../../lib/ui/motion';

/** After the bar has grown to midnight */
const SLIDE_AFTER_MS = 1250;
const HOURS = [0, 6, 12, 18, 24];
const share = (minutes: number) => `${(minutes / DAY_MINUTES) * 100}%`;
/** Fixed places of the stars: left of dawn and right of dusk */
const STARS = Array.from({ length: 26 }, (_, i) => {
  const x = ((i * 37) % 100) / 100;
  return { left: i % 2 ? 1 + x * 13 : 87 + x * 11, top: `${10 + ((i * 53) % 55)}%`, size: i % 5 === 0 ? 3 : 2 };
});

/** Whether the next day shows: slides there by itself once a rest passes midnight */
export function useShownDay(crosses: boolean): [boolean, (next: boolean) => void] {
  const [next, setNext] = useState(false);
  const first = useRef(true);
  useEffect(() => {
    // An opened window begins with the day the rest begins on
    const opened = first.current;
    first.current = false;
    if (!crosses || opened) return setNext(false);
    if (reducedMotion()) return setNext(true);
    const timer = window.setTimeout(() => setNext(true), SLIDE_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [crosses]);
  return [crosses && next, setNext];
}

interface DayBarProps {
  /** Minutes since midnight */
  now: number;
  /** Length of the rest; 0 shows only the present */
  minutes: number;
  /** The day after shows instead */
  next: boolean;
  onDay?: (next: boolean) => void;
  /** DM roles set the time */
  onChangeNow?: () => void;
  /** What the rest is, for those who can't see the strip */
  rest: string;
  t: TranslationDictionary['rests'];
}

export default function DayBar({ now, minutes, next, onDay, onChangeNow, rest, t }: DayBarProps) {
  const end = now + minutes;
  const crosses = end > DAY_MINUTES;
  const time = clockText(now);
  const label = formatMessage(t.now, { time });
  return (
    <div className="realm-day" role="group" aria-label={formatMessage(t.dayBar, { now: formatMessage(t.clock, { time }), rest }).trim()}>
      <div className="realm-day__track" data-next={next || undefined}>
        <Day orb={now} t={t} hidden={next}>
          <span className="realm-day__past" style={{ width: share(now) }} />
          {minutes > 0 && <span className="realm-day__rest" style={{ left: share(now), width: share(Math.min(end, DAY_MINUTES) - now) }} />}
          <span className="realm-day__line" style={{ left: share(now) }} />
          <span className="realm-day__now" style={{ '--realm-day-now': share(now) } as CSSProperties}>
            {onChangeNow && !next ? (
              <button type="button" aria-label={formatMessage(t.changeNow, { time })} onClick={onChangeNow}>
                {label}
                <Icon name="pencil" />
              </button>
            ) : (
              <span>{label}</span>
            )}
          </span>
        </Day>
        {crosses && (
          <Day orb={end - DAY_MINUTES} t={t} hidden={!next}>
            <span className="realm-day__rest" data-late style={{ left: 0, width: share(end - DAY_MINUTES) }} />
            <span className="realm-day__until" style={{ left: `min(${share(end - DAY_MINUTES)}, 100% - 5.5rem)` }}>
              {formatMessage(t.until, { time: clockText(end - DAY_MINUTES) })}
            </span>
          </Day>
        )}
      </div>
      {crosses && onDay && (
        <button type="button" className="realm-day__turn" data-back={next || undefined} aria-label={next ? t.showFirstDay : t.showNextDay} title={next ? t.showFirstDay : t.showNextDay} onClick={() => onDay(!next)}>
          <Icon name={next ? 'chevron-left' : 'chevron-right'} />
        </button>
      )}
    </div>
  );
}

/** Percent left and right of the moon in which no star stands */
const MOON_CLEAR = 6;

function Day({ orb, hidden, t, children }: { orb: number; hidden: boolean; t: TranslationDictionary['rests']; children: ReactNode }) {
  const night = isNight(orb / 60);
  const stars = night ? STARS.filter(({ left }) => Math.abs(left - (orb / DAY_MINUTES) * 100) > MOON_CLEAR) : STARS;
  return (
    <div className="realm-day__one" aria-hidden={hidden || undefined}>
      <div className="realm-day__picture">
        <Artwork id="banner-road" sizes="(min-width: 52rem) 48rem, 100vw" eager />
        <span className="realm-day__hues" />
        {stars.map((star, index) => (
          <i key={index} className="realm-day__star" style={{ left: `${star.left}%`, top: star.top, width: star.size, height: star.size }} />
        ))}
        <span className="realm-day__orb" data-night={night || undefined} style={{ left: share(orb) }} />
      </div>
      <div className="realm-day__strip">{children}</div>
      <div className="realm-day__hours" aria-hidden="true">
        {HOURS.map((hour) => (
          <span key={hour}>{formatMessage(t.clock, { time: hour })}</span>
        ))}
      </div>
    </div>
  );
}
