/**
 * The table of a campaign, kept in step with what the DM shows (plan 07b):
 * the state everyone reads, the running session, and for DM roles pictures
 * and queue. Showing something announces a change signal, so every browser
 * loads the one row again.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Identity } from '../../lib/crypto/identity';
import { fetchRunningSession } from '../../lib/campaign/sessionsClient';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { loadPictures, loadStage, type Opened, type OpenPicture } from '../../lib/presentation/store';
import type { AlbumsPayload } from '../../lib/presentation/albums';
import type { StagePayload, StageQueuePayload } from '../../lib/presentation/stage';
import { useCampaignKeys } from '../campaign/workspace/useCampaignKeys';

export interface LoadedTable {
  /** Null while the reader's key is missing */
  stage: StagePayload | null;
  session: string | null;
  pictures: OpenPicture[];
  queue: StageQueuePayload;
  /** Null for players, and while this browser can't read them */
  albums: AlbumsPayload | null;
}

const TABLES = ['campaign_content', 'campaign_sessions'] as const;
/** Showing something should reach the table without a noticeable wait */
const THROTTLE_MS = 250;

export function useTable(campaignId: string, identity: Identity, isDm: boolean): { context: Opened | null; table: LoadedTable | null; failed: boolean; reload: () => Promise<void> } {
  const { keys, failed: keysFailed } = useCampaignKeys(campaignId, identity);
  const context = useMemo(() => (keys ? { campaignId, keys, identity } : null), [campaignId, keys, identity]);
  const [table, setTable] = useState<LoadedTable | null>(null);
  const [failed, setFailed] = useState(false);
  const run = useRef(0);
  const reload = useCallback(async () => {
    if (!context) return;
    const mine = ++run.current;
    try {
      const [stage, session, own] = await Promise.all([loadStage(context), fetchRunningSession(campaignId), isDm ? loadPictures(context) : null]);
      // An older answer never replaces a newer one
      if (mine !== run.current) return;
      setTable({ stage, session: session?.id ?? null, pictures: own?.pictures ?? [], queue: own?.queue ?? { v: 1, items: [] }, albums: own?.albums ?? null });
      setFailed(false);
    } catch (err) {
      console.error('[presentation] Loading the table failed:', err instanceof Error ? err.name : 'unknown');
      if (mine === run.current) setFailed(true);
    }
  }, [context, campaignId, isDm]);
  useEffect(() => void reload(), [reload]);
  useRealtime(campaignId, TABLES, () => void reload(), { enabled: context !== null, throttleMs: THROTTLE_MS, catchUp: true });
  // What stands there stays when looking again fails
  return { context, table, failed: (failed || keysFailed) && table === null, reload };
}
