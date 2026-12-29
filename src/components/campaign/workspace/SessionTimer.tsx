/**
 * Knows whether a session runs, on every campaign page (phase S), and
 * follows starts, ends and changed plans live. What a running one shows (the
 * bar under the navbar, time played and time of day) loads with it, so pages
 * without a session do without.
 */
import { useCallback, useState } from 'react';
import { later } from '../../base/Later';
import type { Locale } from '../../../i18n';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import type { RunningSession } from '../../../lib/campaign/sessionTimer';
import { fetchRunningSession } from '../../../lib/campaign/sessionsClient';

const SessionBar = later(() => import('./SessionBar'));

interface SessionTimerProps {
  lang: Locale;
  campaignId: string;
  isDm: boolean;
  initial: RunningSession | null;
}

const LIVE_TABLES = ['campaign_sessions'] as const;

export default function SessionTimer({ lang, campaignId, isDm, initial }: SessionTimerProps) {
  const [session, setSession] = useState<RunningSession | null>(initial);
  const reload = useCallback(async () => {
    try {
      setSession(await fetchRunningSession(campaignId));
    } catch (err) {
      console.error('[sessions] Reloading the session failed:', err);
    }
  }, [campaignId]);
  useRealtime(campaignId, LIVE_TABLES, () => void reload());
  return session && <SessionBar lang={lang} campaignId={campaignId} isDm={isDm} session={session} reload={reload} />;
}
