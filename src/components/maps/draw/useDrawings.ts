/**
 * The drawings of the campaign for DM roles (plan
 * 20261224_plan_map_drawing.md, section 5). What opens them loads on its own,
 * so players' pages stay without it.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CampaignKeys } from '../../../lib/campaign/keys';
import type { Identity } from '../../../lib/crypto/identity';
import type { DraftDrawing, LockedDrawing, OpenableDrawing } from '../../../lib/maps/drawing/drawings';
import { useRealtime } from '../../../lib/realtime/useRealtime';

export interface Drawings {
  all: readonly OpenableDrawing[];
  /** Those nobody can open here */
  locked: readonly LockedDrawing[];
  drafts: readonly DraftDrawing[];
}

const LIVE_TABLES = ['campaign_content', 'campaign_map_drawings'] as const;

/** Null until they are loaded; `reload` says whether that worked; `covered`: an open map lies over the list, so signals wait */
export function useDrawings(campaignId: string, keys: CampaignKeys | null, identity: Identity, { enabled, covered }: { enabled: boolean; covered: boolean }): { drawings: Drawings | null; reload: () => Promise<boolean> } {
  const [drawings, setDrawings] = useState<Drawings | null>(null);
  const reload = useCallback(async () => {
    if (!enabled || !keys) return false;
    try {
      const { loadDrafts, loadDrawings } = await import('../../../lib/maps/drawing/drawings');
      const { drawings: all, locked } = await loadDrawings(campaignId, keys, identity);
      setDrawings({ all, locked, drafts: await loadDrafts(campaignId, [...all, ...locked]) });
      return true;
    } catch (err) {
      console.error('[maps] Loading the drawings failed:', err instanceof Error ? err.name : 'unknown');
      return false;
    }
  }, [campaignId, keys, identity, enabled]);
  // An address that names a drawing needs the list as well
  const asked = useRef(false);
  useEffect(() => {
    if (!keys || (covered && asked.current)) return;
    asked.current = true;
    void reload();
  }, [reload, keys, covered]);
  useRealtime(campaignId, LIVE_TABLES, () => void reload(), { enabled: enabled && keys !== null && !covered, throttleMs: 3000 });
  return { drawings, reload };
}
