/**
 * Session timer bar (phase S): full width under the navbar on every
 * campaign page while a session with a planned end runs, and the time played
 * with the time of day in every running session (SessionClock.tsx). The bar itself is
 * one CSS animation (see .realm-session-bar in global.css); this island only
 * sets its duration and delay, keeps the screen reader text current (once a
 * minute) and follows planned-end changes live. DM roles get a notice with
 * "End session" and "+15 min" once the planned end is reached; nothing ends
 * the session on its own.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import Button from '../../base/Button';
import Icon from '../../base/Icon';
import { later } from '../../base/Later';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/campaign';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import { formatMessage } from '../../../lib/ui/format';
import { showFailure, showToast } from '../../../lib/ui/toast';
import { remainingParts, timerState, type RunningSession } from '../../../lib/campaign/sessionTimer';
import { fetchRunningSession, postSessionAction } from '../../../lib/campaign/sessionsClient';
import { OPEN_SESSION_END_EVENT } from '../../../lib/ui/campaignEvents';
import '../../../styles/campaign.css';

interface SessionTimerProps {
  lang: Locale;
  campaignId: string;
  isDm: boolean;
  initial: RunningSession | null;
}

// Only pages with a running session need it
const SessionClock = later(() => import('./SessionClock'));

const LIVE_TABLES = ['campaign_sessions'] as const;
const TICK_MS = 30000;

export default function SessionTimer({ lang, campaignId, isDm, initial }: SessionTimerProps) {
  const t = getTranslations(lang).campaignSessions;
  const [session, setSession] = useState<RunningSession | null>(initial);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const toasted = useRef<string | null>(null);

  const reload = useCallback(async () => {
    try {
      setSession(await fetchRunningSession(campaignId));
      setNow(Date.now());
    } catch (err) {
      console.error('[sessions] Reloading the session failed:', err);
    }
  }, [campaignId]);
  useRealtime(campaignId, LIVE_TABLES, () => void reload());

  const state = session?.plannedEndAt ? timerState(session.startedAt, session.plannedEndAt, now) : null;

  // The animation needs no ticks; the text and the overdue switch do, at the end exactly
  useEffect(() => {
    if (!state) return;
    const interval = window.setInterval(() => setNow(Date.now()), TICK_MS);
    const atEnd = state.overdue ? undefined : window.setTimeout(() => setNow(Date.now()), state.remainingMs + 50);
    return () => {
      window.clearInterval(interval);
      window.clearTimeout(atEnd);
    };
  }, [state?.durationMs, state?.overdue, session?.plannedEndAt]); // eslint-disable-line react-hooks/exhaustive-deps -- the timer restarts only when its schedule changes

  useEffect(() => {
    if (!isDm || !state?.overdue || !session?.plannedEndAt || toasted.current === session.plannedEndAt) return;
    // Only when the end passes while the page is open, not on every later visit
    if (now - Date.parse(session.plannedEndAt) < TICK_MS * 2) showToast(t.overdueToast, 'warning');
    toasted.current = session.plannedEndAt;
  }, [isDm, state?.overdue, session?.plannedEndAt, now, t.overdueToast]);

  const timeFormat = useMemo(() => new Intl.DateTimeFormat(lang, { timeStyle: 'short' }), [lang]);

  // Keyed on the plan, so a changed end restarts the animation with the new numbers
  const style = useMemo(() => {
    if (!state || !session) return undefined;
    const elapsed = Date.now() - Date.parse(session.startedAt);
    return {
      '--realm-session-duration': `${state.durationMs}ms`,
      '--realm-session-delay': `${-Math.max(elapsed, 0)}ms`,
      '--realm-session-minutes': String(Math.max(Math.round(state.durationMs / 60000), 1)),
    } as CSSProperties;
  }, [session?.startedAt, session?.plannedEndAt, state?.durationMs]); // eslint-disable-line react-hooks/exhaustive-deps -- the animation follows only the schedule

  if (!session) return null;
  const clock = <SessionClock key={session.id} lang={lang} startedAt={session.startedAt} />;
  if (!session.plannedEndAt || !state) return <div className="shrink-0">{clock}</div>;

  const endTime = timeFormat.format(new Date(session.plannedEndAt));
  const parts = remainingParts(state.remainingMs);
  const valueText = state.overdue
    ? formatMessage(t.overdue, { time: endTime })
    : parts.hours > 0
      ? formatMessage(t.remainingHours, { hours: parts.hours, minutes: parts.minutes, time: endTime })
      : formatMessage(t.remainingMinutes, { minutes: parts.totalMinutes, time: endTime });

  const act = async (body: Record<string, unknown>) => {
    setBusy(true);
    try {
      await postSessionAction(campaignId, body);
      await reload();
    } catch (err) {
      console.error('[sessions] Changing the session failed:', err);
      showFailure(err, t.networkError);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="shrink-0">
      <div
        key={session.plannedEndAt}
        className="realm-session-bar"
        data-overdue={String(state.overdue)}
        role="progressbar"
        aria-label={t.barLabel}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(state.remaining * 100)}
        aria-valuetext={valueText}
        title={valueText}
        style={style}
      >
        <div className="realm-session-bar__fill" />
      </div>
      {clock}
      {isDm && state.overdue && (
        <div className="flex flex-wrap items-center gap-3 border-b border-danger-line bg-danger-surface px-4 py-2 text-xs text-danger" role="status">
          <Icon name="clock" />
          <span className="font-semibold">{valueText}</span>
          <div className="ml-auto flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" busy={busy} onClick={() => void act({ action: 'plan', extendMinutes: 15 })}>
              {formatMessage(t.extend, { minutes: 15 })}
            </Button>
            <Button size="sm" variant="danger" busy={busy} onClick={() => window.dispatchEvent(new Event(OPEN_SESSION_END_EVENT))}>
              {t.end}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
