/**
 * The time of day in the game under the campaign's calendar: everybody sees
 * the day, DM roles set the time and let the group rest from here.
 */
import { useState } from 'react';
import Button from '../base/Button';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/rests';
import { dayPartOf } from '../../lib/calendar/time';
import { OPEN_REST_EVENT } from '../../lib/ui/campaignEvents';
import DayBar from './DayBar';
import TimeQuestion from './TimeQuestion';
import styles from '../../styles/rest.late.css?url';

export { styles };

interface GameTimeProps {
  lang: Locale;
  /** undefined: nobody has said it yet */
  time: number | undefined;
  isDm: boolean;
  busy: boolean;
  /** Resolves to whether it was stored */
  onTime: (time: number) => Promise<boolean>;
}

export default function GameTime({ lang, time, isDm, busy, onTime }: GameTimeProps) {
  const t = getTranslations(lang).rests;
  const [asking, setAsking] = useState(false);
  if (time === undefined && !isDm) return null;
  return (
    <section className="realm-surface space-y-4 p-5" aria-label={t.time}>
      {/* The question has a title of its own */}
      {(time !== undefined || !asking) && <h2 className="font-serif text-xl font-semibold text-heading">{time === undefined ? t.time : t.dayParts[dayPartOf(time)]}</h2>}
      {time !== undefined && (
        <DayBar now={time} minutes={0} next={false} onChangeNow={isDm && !asking ? () => setAsking(true) : undefined} rest="" t={t} />
      )}
      {asking ? (
        <TimeQuestion time={time ?? null} busy={busy} onAnswer={(next) => void onTime(next).then((stored) => stored && setAsking(false))} onBack={() => setAsking(false)} t={t} />
      ) : (
        isDm && (
          <div className="-ml-3 flex flex-wrap gap-x-2">
            {time === undefined && (
              <Button variant="secondary" icon="hourglass" onClick={() => setAsking(true)}>
                {t.setTime}
              </Button>
            )}
            <Button variant="secondary" icon="moon-star" onClick={() => window.dispatchEvent(new Event(OPEN_REST_EVENT))}>
              {t.letRest}
            </Button>
          </div>
        )
      )}
    </section>
  );
}
