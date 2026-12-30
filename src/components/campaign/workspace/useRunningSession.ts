/**
 * The running session of a campaign, which follows starts, ends and changed
 * plans live (phase S), for the campaign pages and the character sheet.
 */
import { useCallback, useState } from 'react';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import type { RunningSession } from '../../../lib/campaign/sessionTimer';
import { fetchRunningSession } from '../../../lib/campaign/sessionsClient';

const LIVE_TABLES = ['campaign_sessions'] as const;

export function useRunningSession(campaignId: string, initial: RunningSession | null) {
  const [session, setSession] = useState<RunningSession | null>(initial);
  const reload = useCallback(async () => {
    try {
      setSession(await fetchRunningSession(campaignId));
    } catch (err) {
      console.error('[sessions] Reloading the session failed:', err);
    }
  }, [campaignId]);
  useRealtime(campaignId, LIVE_TABLES, () => void reload());
  return { session, reload };
}
