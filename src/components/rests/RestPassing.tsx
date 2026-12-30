/**
 * The time of the rest passes: light, sun, moon and stars of the painted road
 * follow the clock, the whole group stands below. After a Long Rest everyone's
 * hit points fill, one after the other; after a Short Rest each player rolls
 * on their own. A press shows the end at once, reduced motion shows only that.
 */
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import Artwork from '../base/Artwork';
import Button from '../base/Button';
import CharacterAvatar from '../character/CharacterAvatar';
import type { TranslationDictionary } from '../../i18n/en';
import { DAY_MINUTES } from '../../lib/calendar';
import { restOfLength } from '../../lib/calendar/time';
import { lightAt, moonAt, nightAt, passingMs, sunAt, type SkyPlace } from '../../lib/rests/dayLight';
import { resting, type OpenRest } from '../../lib/rests/openRest';
import { clockText, restFor } from '../../lib/rests/texts';
import { reducedMotion } from '../../lib/ui/motion';
import HitPointRise from './HitPointRise';
import { crossesMidnight, dateText, restEnd, type RestDates } from './restTime';
import type { RestPerson } from './useRestPeople';

/** The scene stands still before the time begins to pass */
const STILL_MS = 500;
/** The first line gives way to the date */
const LINE_MS = 650;
const STARS = Array.from({ length: 40 }, (_, i) => ({ left: `${(i * 61) % 100}%`, top: `${(i * 29) % 52}%`, size: i % 5 === 0 ? 3 : 2 }));

interface RestPassingProps {
  rest: OpenRest;
  people: readonly RestPerson[] | null;
  dates: RestDates;
  /** Midnight is past: the day after shows in the heading too */
  onNextDay: () => void;
  onDone: () => void;
  t: TranslationDictionary['rests'];
}

const place = (name: string, { x, y, shown }: SkyPlace): [string, string][] => [
  [`--${name}-x`, `${x}%`],
  [`--${name}-y`, `${y}%`],
  [`--${name}`, String(shown)],
];

export default function RestPassing({ rest, people, dates, onNextDay, onDone, t }: RestPassingProps) {
  const { from, minutes } = rest.plan;
  const kind = restOfLength(minutes) ?? 'short';
  const scene = useRef<HTMLDivElement>(null);
  const clock = useRef<HTMLSpanElement>(null);
  const [over, setOver] = useState(reducedMotion);
  /** 0 what begins, 1 the day it begins, 2 the day after, 3 what is over */
  const [line, setLine] = useState(0);
  const crosses = crossesMidnight(rest.plan);

  const show = useCallback(
    (passed: number) => {
      const hours = (from.time + passed) / 60;
      const values = [['--rest-light', lightAt(hours)], ['--rest-night', nightAt(hours).toFixed(3)], ...place('sun', sunAt(hours)), ...place('moon', moonAt(hours))];
      for (const [name, value] of values) scene.current?.style.setProperty(name, value);
      if (clock.current) clock.current.textContent = clockText(Math.floor(from.time + passed) % DAY_MINUTES);
    },
    [from.time],
  );

  useEffect(() => {
    if (over) return show(minutes);
    const length = passingMs(minutes);
    let frame = 0;
    let begun: number | null = null;
    const step = (now: number) => {
      begun ??= now;
      const gone = now - begun;
      const share = Math.min(1, Math.max(0, (gone - STILL_MS) / length));
      show(minutes * share);
      setLine(gone < LINE_MS ? 0 : crosses && from.time + minutes * share >= DAY_MINUTES ? 2 : 1);
      if (share < 1) frame = requestAnimationFrame(step);
      else setOver(true);
    };
    show(0);
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [over, minutes, from.time, crosses, show]);

  const nextDay = crosses && (over || line === 2);
  useEffect(() => {
    if (nextDay) onNextDay();
  }, [nextDay, onNextDay]);

  const done = kind === 'long' ? t.passing.longDone : t.passing.shortDone;
  const day = (next: boolean) => dateText(dates, next && dates.calendar ? restEnd(dates.calendar, rest.plan) : from) ?? (next ? t.nextDay : t.passing[kind]);
  const text = over ? done : line === 0 ? t.passing[kind] : day(line === 2);
  const present = resting(rest);
  return (
    <div className="space-y-5">
      <div className="realm-passing" data-over={over || undefined}>
        <div ref={scene} className="realm-passing__scene" style={{ '--rest-light': lightAt(from.time / 60) } as CSSProperties}>
          <Artwork id="banner-road" sizes="(min-width: 52rem) 50rem, 170vw" eager />
          <span className="realm-passing__light" />
          <span className="realm-passing__stars">
            {STARS.map((star, index) => (
              <i key={index} className="realm-day__star" style={{ left: star.left, top: star.top, width: star.size, height: star.size }} />
            ))}
          </span>
          <span className="realm-passing__sun" />
          <span className="realm-passing__moon" />
          <p className="realm-passing__time">
            <span ref={clock} className="realm-passing__clock" aria-hidden="true" />
            <span aria-live="polite">{text}</span>
          </p>
        </div>
        <ul className="realm-passing__group">
          {present.map(({ characterId, gains }, index) => {
            const person = people?.find(({ id }) => id === characterId);
            const gained = gains && restFor(gains, minutes) === 'long' ? gains.long.hp : 0;
            return (
              <li key={characterId}>
                <span className="realm-passing__face realm-rest-face">
                  <CharacterAvatar portrait={person?.card?.portrait ?? null} art={person?.card?.art} size="lg" />
                </span>
                {gained > 0 && over && (
                  <b className="realm-passing__gain" style={{ '--rise-at': index } as CSSProperties} aria-hidden="true">
                    +{gained}
                  </b>
                )}
                <b className="block truncate font-serif text-lg font-semibold text-heading">{person?.card?.name ?? t.unnamed}</b>
                {gains && gains.max > 0 && <HitPointRise from={gains.now} to={Math.min(gains.max, gains.now + gained)} max={gains.max} rising={over} index={index} t={t} />}
              </li>
            );
          })}
        </ul>
      </div>
      <p className="realm-passing__go">
        <Button variant={over ? 'primary' : 'ghost'} className={over ? 'w-full max-w-80' : undefined} onClick={() => (over ? onDone() : setOver(true))}>
          {over ? t.onward : t.skip}
        </Button>
      </p>
    </div>
  );
}
