/**
 * How long the running session lasts, how much time is left and what time it
 * is, with the bar at the top of the page (SessionProgress.tsx), for every member on
 * all campaign pages and on the sheets of characters in it (plan 20261221_plan_next_stage/02_interface_polish.md):
 * in the middle of the header on wide windows, in a row below it on
 * narrow ones, where it folds away. The device remembers that it is folded.
 */
import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from '../../base/Icon';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/campaign';
import { playedParts, remainingParts, timerState, type RunningSession } from '../../../lib/campaign/sessionTimer';
import { formatMessage } from '../../../lib/ui/format';
import SessionProgress from './SessionProgress';
import { useSessionNow } from './useSessionNow';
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

export default function SessionClock({ lang, session: { startedAt, plannedEndAt } }: { lang: Locale; session: RunningSession }) {
  const t = getTranslations(lang).campaignSessions;
  const now = useSessionNow(startedAt, plannedEndAt);
  const [folded, setFolded] = useFolded();
  /** The header's place; the page's layout renders it before this island */
  const [slot] = useState(() => document.querySelector('[data-session-clock]'));

  const timeFormat = useMemo(() => new Intl.DateTimeFormat(lang, { timeStyle: 'short' }), [lang]);
  const two = (minutes: number) => String(minutes).padStart(2, '0');
  const played = playedParts(Date.parse(startedAt), now);
  const state = plannedEndAt ? timerState(startedAt, plannedEndAt, now) : null;
  const left = state && remainingParts(state.remainingMs);
  const leftText = !left ? '' : state.overdue ? t.clock.over : left.hours > 0 ? formatMessage(t.clock.leftHours, { hours: left.hours, minutes: two(left.minutes) }) : formatMessage(t.clock.leftMinutes, { minutes: left.minutes });
  const values = (
    <>
      <span className="realm-session-clock__played flex items-center gap-1.5 text-fg-secondary" title={t.clock.played}>
        <Icon name="hourglass" className="shrink-0" />
        <span className="sr-only">{t.clock.played}: </span>
        {formatMessage(t.clock.hours, { hours: played.hours, minutes: two(played.minutes) })}
      </span>
      {state && plannedEndAt && (
        <span className={`flex items-center gap-1.5 font-semibold ${state.overdue ? 'text-danger' : 'text-accent'}`} title={formatMessage(t.plannedEnd, { time: timeFormat.format(new Date(plannedEndAt)) })}>
          <Icon name="flag" className="shrink-0" />
          {leftText}
        </span>
      )}
      <span className="flex items-center gap-1.5 text-fg" title={t.clock.time}>
        <Icon name="clock" className="shrink-0" />
        <span className="sr-only">{t.clock.time}: </span>
        {formatMessage(t.clock.now, { time: timeFormat.format(now) })}
      </span>
    </>
  );

  return (
    <>
      {state && plannedEndAt && <SessionProgress startedAt={startedAt} plannedEndAt={plannedEndAt} state={state} label={t.barLabel} text={leftText} />}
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
