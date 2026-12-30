/**
 * Knows whether a session runs, on every campaign page (phase S), and
 * follows starts, ends and changed plans live. What a running one shows (the
 * bar at the top of the page, time played and time of day) loads with it, so pages
 * without a session do without. The dialog "Change play time" is waited for
 * here, not in the bar, so a press before the bar is there counts.
 */
import { later } from '../../base/Later';
import type { Locale } from '../../../i18n';
import type { RunningSession } from '../../../lib/campaign/sessionTimer';
import { OPEN_SESSION_PLAN_EVENT } from '../../../lib/ui/campaignEvents';
import SessionRoom from './SessionRoom';
import { useRunningSession } from './useRunningSession';

const SessionBar = later(() => import('./SessionBar'), { placeholder: SessionRoom });
const SessionPlan = later(() => import('./SessionStartDialog'), { start: 'event', event: OPEN_SESSION_PLAN_EVENT });

interface SessionTimerProps {
  lang: Locale;
  campaignId: string;
  isDm: boolean;
  initial: RunningSession | null;
}

export default function SessionTimer({ lang, campaignId, isDm, initial }: SessionTimerProps) {
  const { session, reload } = useRunningSession(campaignId, initial);
  return (
    session && (
      <>
        <SessionBar lang={lang} isDm={isDm} session={session} />
        {isDm && <SessionPlan campaignId={campaignId} lang={lang} running={session} onChanged={reload} />}
      </>
    )
  );
}
