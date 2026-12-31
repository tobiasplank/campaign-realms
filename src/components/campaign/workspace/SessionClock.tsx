/**
 * How long the running session lasts, how much time is left and what time it
 * is, with the bar at the top of the page (SessionProgress.tsx), for every member on
 * all campaign pages and on the sheets of characters in it (plan 20261221_plan_next_stage/02_interface_polish.md):
 * one line in the header that folds to its symbol. The sheet has more room
 * there and shows every value, on phones two lines beside the logo. The device
 * remembers that it is folded.
 */
import { useEffect, useMemo, useState } from 'react';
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
  const head = slot?.closest('[data-campaign-head]');
  // On phones the open clock takes the place of the name in the header
  useEffect(() => {
    head?.toggleAttribute('data-session', !folded);
    return () => head?.removeAttribute('data-session');
  }, [head, folded]);

  const timeFormat = useMemo(() => new Intl.DateTimeFormat(lang, { timeStyle: 'short' }), [lang]);
  const two = (minutes: number) => String(minutes).padStart(2, '0');
  const played = playedParts(Date.parse(startedAt), now);
  const state = plannedEndAt ? timerState(startedAt, plannedEndAt, now) : null;
  const left = state && remainingParts(state.remainingMs);
  const leftText = !left ? '' : state.overdue ? t.clock.over : left.hours > 0 ? formatMessage(t.clock.leftHours, { hours: left.hours, minutes: two(left.minutes) }) : formatMessage(t.clock.headMinutes, { minutes: left.minutes });
  const bar = state && plannedEndAt && <SessionProgress startedAt={startedAt} plannedEndAt={plannedEndAt} state={state} label={t.barLabel} text={leftText} />;

  const playedTime = played.hours === 0 ? formatMessage(t.clock.minutes, { minutes: played.minutes }) : head ? formatMessage(t.clock.playedHours, { hours: played.hours, minutes: played.minutes }) : formatMessage(t.clock.hours, { hours: played.hours, minutes: two(played.minutes) });
  const playedText = formatMessage(t.clock.playedShort, { time: playedTime });
  const nowText = formatMessage(t.clock.now, { time: timeFormat.format(now) });
  const headLeft = head && left && !state.overdue && left.hours > 0 ? formatMessage(t.clock.headHours, { hours: left.hours, minutes: left.minutes }) : leftText;
  const all = [nowText, playedText, headLeft].filter(Boolean).join(', ');

  return (
    <>
      {bar}
      {slot &&
        createPortal(
          <button type="button" className="realm-head-clock" data-overdue={state?.overdue || undefined} aria-expanded={!folded} aria-label={`${folded ? t.clock.show : t.clock.hide}: ${all}`} title={all} onClick={() => setFolded(!folded)}>
            <Icon name="clock" className="shrink-0" />
            {!folded &&
              (head ? (
                <span aria-hidden="true">
                  <span className="realm-head-clock__wide">{nowText}, </span>
                  {headLeft || playedText}
                </span>
              ) : (
                <span className="realm-head-clock__values" aria-hidden="true">
                  <span>{nowText}</span>
                  <span className="realm-head-clock__played">{playedText}</span>
                  {headLeft && <span>{headLeft}</span>}
                </span>
              ))}
          </button>,
          slot,
        )}
    </>
  );
}
