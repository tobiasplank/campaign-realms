/**
 * What a running session shows on every campaign page (phase S): clock and
 * bar (SessionClock.tsx), and for DM roles the dialog "Change play time" and,
 * once the planned end is reached, a notice with it and "End session".
 * Nothing ends the session on its own.
 */
import { useEffect, useRef } from 'react';
import Button from '../../base/Button';
import Icon from '../../base/Icon';
import { later } from '../../base/Later';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/campaign';
import SessionClock from './SessionClock';
import { useSessionNow } from './useSessionNow';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import type { RunningSession } from '../../../lib/campaign/sessionTimer';
import { OPEN_SESSION_END_EVENT, OPEN_SESSION_PLAN_EVENT } from '../../../lib/ui/campaignEvents';

export { styles } from './SessionClock';

const SessionPlan = later(() => import('./SessionStartDialog'), { start: 'event', event: OPEN_SESSION_PLAN_EVENT });

interface SessionBarProps {
  lang: Locale;
  campaignId: string;
  isDm: boolean;
  session: RunningSession;
  reload: () => Promise<void>;
}

/** Only when the end passes while the page is open, not on every later visit */
const JUST_OVER_MS = 60000;

export default function SessionBar({ lang, campaignId, isDm, session, reload }: SessionBarProps) {
  const t = getTranslations(lang).campaignSessions;
  const now = useSessionNow(session.startedAt, session.plannedEndAt);
  const toasted = useRef<string | null>(null);
  const { plannedEndAt } = session;
  const overdue = plannedEndAt !== null && now >= Date.parse(plannedEndAt);

  useEffect(() => {
    if (!isDm || !overdue || !plannedEndAt || toasted.current === plannedEndAt) return;
    if (now - Date.parse(plannedEndAt) < JUST_OVER_MS) showToast(t.overdueToast, 'warning');
    toasted.current = plannedEndAt;
  }, [isDm, overdue, plannedEndAt, now, t.overdueToast]);

  return (
    <div className="shrink-0">
      <SessionClock key={session.id} lang={lang} session={session} />
      {isDm && overdue && plannedEndAt && (
        <div className="flex flex-wrap items-center gap-3 border-b border-danger-line bg-danger-surface px-4 py-2 text-xs text-danger" role="status">
          <Icon name="clock" />
          <span className="font-semibold">{formatMessage(t.overdue, { time: new Intl.DateTimeFormat(lang, { timeStyle: 'short' }).format(new Date(plannedEndAt)) })}</span>
          <div className="ml-auto flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => window.dispatchEvent(new Event(OPEN_SESSION_PLAN_EVENT))}>
              {t.changePlan}
            </Button>
            <Button size="sm" variant="danger" onClick={() => window.dispatchEvent(new Event(OPEN_SESSION_END_EVENT))}>
              {t.end}
            </Button>
          </div>
        </div>
      )}
      {isDm && <SessionPlan campaignId={campaignId} lang={lang} running={session} onChanged={reload} />}
    </div>
  );
}
