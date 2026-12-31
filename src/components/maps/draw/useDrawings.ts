/**
 * The drawings of the campaign for DM roles (plan
 * 20261224_plan_map_drawing.md, section 5). What opens them loads on its own,
 * so players' pages stay without it.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CampaignKeys } from '../../../lib/campaign/keys';
import { missingOf, type MissingKeys } from '../../../lib/campaign/missingKeys';
import type { Identity } from '../../../lib/crypto/identity';
import type { DraftDrawing, LockedDrawing, OpenableDrawing } from '../../../lib/maps/drawing/drawings';
import { useRealtime } from '../../../lib/realtime/useRealtime';

export interface Drawings {
  all: readonly OpenableDrawing[];
  /** Those nobody can open here */
  locked: readonly LockedDrawing[];
  drafts: readonly DraftDrawing[];
  /** What is wrong with the key of the DM roles these were read with: without it nothing opens, and nobody knows whether anything is damaged */
  missing: MissingKeys;
}

const LIVE_TABLES = ['campaign_content', 'campaign_map_drawings'] as const;

/** Null until they are loaded; `reload` says whether that worked; `open`: while this drawing lies over the list, signals wait */
export function useDrawings(campaignId: string, keys: CampaignKeys | null, identity: Identity, { enabled, open }: { enabled: boolean; open: string | null }): { drawings: Drawings | null; reload: () => Promise<boolean> } {
  const [drawings, setDrawings] = useState<Drawings | null>(null);
  /** Loads answer in any order; an older one never replaces a newer one, which may have had the key */
  const runs = useRef({ begun: 0, shown: 0 });
  const reload = useCallback(async () => {
    if (!enabled || !keys) return false;
    const run = ++runs.current.begun;
    try {
      const { loadDrafts, loadDrawings } = await import('../../../lib/maps/drawing/drawings');
      const { drawings: all, locked } = await loadDrawings(campaignId, keys, identity);
      const drafts = await loadDrafts(campaignId, [...all, ...locked]);
      if (run < runs.current.shown) return true;
      runs.current.shown = run;
      setDrawings({ all, locked, drafts, missing: missingOf(keys, 'dm') });
      return true;
    } catch (err) {
      console.error('[maps] Loading the drawings failed:', err instanceof Error ? err.name : 'unknown');
      return false;
    }
  }, [campaignId, keys, identity, enabled]);
  // A drawing that is only named by the address and doesn't open yet covers nothing: it opens once its key is there
  const covered = drawings?.all.some(({ id }) => id === open) ?? false;
  useEffect(() => {
    if (!covered) void reload();
  }, [reload, covered]);
  useRealtime(campaignId, LIVE_TABLES, () => void reload(), { enabled: enabled && keys !== null && !covered, throttleMs: 3000 });
  return { drawings, reload };
}
