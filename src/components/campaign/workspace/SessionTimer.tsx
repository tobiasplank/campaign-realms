/**
 * Knows whether a session runs, on every campaign page (phase S), and
 * follows starts, ends and changed plans live. What a running one shows (the
 * bar under the navbar, time played and time of day) loads with it, so pages
 * without a session do without.
 */
import { later } from '../../base/Later';
import type { Locale } from '../../../i18n';
import type { RunningSession } from '../../../lib/campaign/sessionTimer';
import SessionRoom from './SessionRoom';
import { useRunningSession } from './useRunningSession';

const SessionBar = later(() => import('./SessionBar'), { placeholder: SessionRoom });

interface SessionTimerProps {
  lang: Locale;
  campaignId: string;
  isDm: boolean;
  initial: RunningSession | null;
}

export default function SessionTimer({ lang, campaignId, isDm, initial }: SessionTimerProps) {
  const { session, reload } = useRunningSession(campaignId, initial);
  return session && <SessionBar lang={lang} campaignId={campaignId} isDm={isDm} session={session} reload={reload} />;
}
