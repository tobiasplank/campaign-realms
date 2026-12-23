/**
 * Leaders, votes and inactive characters and parties of a campaign with live
 * updates (src/lib/campaign/roster.ts), for the rosters of the players page
 * and the dashboard.
 */
import { useCallback, useEffect, useState } from 'react';
import { EMPTY_ROSTER, fetchRoster, type Roster } from '../../../lib/campaign/roster';
import { useRealtime } from '../../../lib/realtime/useRealtime';

const ROSTER_TABLES = ['campaign_party_settings', 'campaign_party_votes', 'campaign_inactive_characters', 'campaign_party_members'] as const;

export function useRoster(campaignId: string): { roster: Roster; /** Loaded, or loading failed */ settled: boolean; reload: () => void } {
  const [roster, setRoster] = useState<Roster>(EMPTY_ROSTER);
  const [settled, setSettled] = useState(false);
  const [run, setRun] = useState(0);
  useEffect(() => {
    let active = true;
    fetchRoster(campaignId)
      .then((next) => active && setRoster(next))
      .catch((err) => console.error('[roster] Loading failed:', err))
      .finally(() => active && setSettled(true));
    return () => {
      active = false;
    };
  }, [campaignId, run]);
  const reload = useCallback(() => setRun((count) => count + 1), []);
  useRealtime(campaignId, ROSTER_TABLES, reload, { throttleMs: 500 });
  return { roster, settled, reload };
}
