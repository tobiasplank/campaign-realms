/**
 * How long the running session lasts and what time it is, for every member on
 * all campaign pages and on the sheets of characters in it (plan 20261221_plan_next_stage/02_interface_polish.md):
 * in the middle of the header on wide windows, below the session bar on
 * narrow ones, where it folds away. The device remembers that it is folded.
 */
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from '../../base/Icon';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/campaign';
import { nextClockChange, playedParts } from '../../../lib/campaign/sessionTimer';
import { formatMessage } from '../../../lib/ui/format';
import styles from '../../../styles/session-clock.late.css?url';

export { styles };

const FOLDED_KEY = 'realm:session-clock';

function useFolded(): [boolean, (folded: boolean) => void] {
  const [folded, setFolded] = useState(() => {
    try {
      return window.localStorage.getItem(FOLDED_KEY) === 'folded';
    } catch {
      return false;
    }
  });
  const change = (next: boolean) => {
    setFolded(next);
    try {
      window.localStorage.setItem(FOLDED_KEY, next ? 'folded' : 'open');
    } catch {
      // Storage unavailable: the choice lasts for this page only
    }
  };
  return [folded, change];
}

export default function SessionClock({ lang, startedAt }: { lang: Locale; startedAt: string }) {
  const t = getTranslations(lang).campaignSessions;
  const start = Date.parse(startedAt);
  const [now, setNow] = useState(() => Date.now());
  const [folded, setFolded] = useFolded();
  /** The header's place; the page's layout renders it before this island */
  const [slot] = useState(() => document.querySelector('[data-session-clock]'));

  useEffect(() => {
    const timer = window.setTimeout(() => setNow(Date.now()), nextClockChange(start, now));
    return () => window.clearTimeout(timer);
  }, [start, now]);
  // Timers of a hidden tab or a sleeping device come late
  useEffect(() => {
    const seen = () => document.visibilityState === 'visible' && setNow(Date.now());
    document.addEventListener('visibilitychange', seen);
    return () => document.removeEventListener('visibilitychange', seen);
  }, []);

  const timeFormat = useMemo(() => new Intl.DateTimeFormat(lang, { timeStyle: 'short' }), [lang]);
  const played = playedParts(start, now);
  const values = (
    <>
      <span className="flex items-center gap-1.5 font-semibold text-accent" title={t.clock.played}>
        <Icon name="hourglass" className="shrink-0" />
        <span className="sr-only">{t.clock.played}: </span>
        {formatMessage(t.clock.hours, { hours: played.hours, minutes: String(played.minutes).padStart(2, '0') })}
      </span>
      <span className="h-4 w-px bg-line" aria-hidden="true" />
      <span className="flex items-center gap-1.5 text-fg" title={t.clock.time}>
        <Icon name="clock" className="shrink-0" />
        <span className="sr-only">{t.clock.time}: </span>
        {formatMessage(t.clock.now, { time: timeFormat.format(now) })}
      </span>
    </>
  );

  return (
    <>
      {slot && createPortal(<div className="realm-session-clock">{values}</div>, slot)}
      <div className="realm-session-fold" data-folded={folded || undefined}>
        {!folded && <div className="realm-session-clock">{values}</div>}
        <button type="button" className="realm-session-fold__toggle" aria-expanded={!folded} aria-label={folded ? t.clock.show : t.clock.hide} title={folded ? t.clock.show : t.clock.hide} onClick={() => setFolded(!folded)}>
          {folded && <Icon name="hourglass" />}
          <Icon name={folded ? 'chevron-down' : 'chevron-up'} />
        </button>
      </div>
    </>
  );
}
