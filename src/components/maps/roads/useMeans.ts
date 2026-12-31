/** The campaign's own means of travel while the tool "Roads" is open (plan 10, step 1b): one that is shared or taken back shows or goes at once */
import { useCallback, useEffect, useRef, useState } from 'react';
import { deleteMeans, loadMeans, saveMeans, type StoredMeans } from '../../../lib/maps/travel/meansStore';
import type { TravelMeans } from '../../../lib/maps/travel/means';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import type { MapAccess } from '../OpenMapPage';

const LIVE_TABLES = ['campaign_content'] as const;

export function useMeans({ campaignId, keys, identity }: MapAccess) {
  const [all, setAll] = useState<readonly StoredMeans[]>([]);
  const [failed, setFailed] = useState(false);
  const newest = useRef(0);
  /** What it found; null when that can't be read */
  const reload = useCallback(async (): Promise<readonly StoredMeans[] | null> => {
    const asked = ++newest.current;
    try {
      const found = await loadMeans(campaignId, keys, identity);
      // An answer from before a change must not bring back what was taken away
      if (asked === newest.current) {
        setAll(found);
        setFailed(false);
      }
      return found;
    } catch (err) {
      console.error('[maps] Loading means of travel failed:', err instanceof Error ? err.name : 'unknown');
      if (asked === newest.current) setFailed(true);
      return null;
    }
  }, [campaignId, keys, identity]);
  useEffect(() => void reload(), [reload]);
  useRealtime(campaignId, LIVE_TABLES, () => void reload());
  return {
    all,
    failed,
    reload,
    save: async (payload: TravelMeans, shared: boolean, before: StoredMeans | null, newId: string): Promise<string> => {
      const id = await saveMeans(campaignId, payload, shared, before, newId, keys, identity);
      await reload();
      return id;
    },
    remove: async (means: StoredMeans): Promise<void> => {
      await deleteMeans(campaignId, means);
      await reload();
    },
  };
}
export type MeansOfCampaign = ReturnType<typeof useMeans>;
