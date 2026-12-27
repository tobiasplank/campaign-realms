/** The fogs of a map in a DM's hands (plan 20261225_plan_map_fog.md, step 4): loading, storing strokes, following other DMs. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { openKeeper, type FogKeeper } from '../../../lib/maps/fog/keeper';
import { coveredMask } from '../../../lib/maps/fog/mask';
import { isFogConflict, loadGroupFogs, newestMap, reconcileViewAudiences, storeFogs, type FoggedMap, type GroupFog } from '../../../lib/maps/fog/store';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import type { MapAccess } from '../OpenMapPage';

const LIVE_TABLES = ['campaign_map_fogs', 'campaign_content'] as const;

export interface FogInHand {
  keeper: FogKeeper<GroupFog>;
  /** Groups whose fog can't be opened */
  locked: readonly string[];
  /** Counts up with every change */
  version: number;
}

export function useFog(access: MapAccess, map: FoggedMap): FogInHand | 'failed' | null {
  const [opened, setOpened] = useState<{ keeper: FogKeeper<GroupFog>; locked: readonly string[] } | 'failed' | null>(null);
  const [version, setVersion] = useState(0);
  const now = useRef({ access, map });
  // After a conflict this page may still hold an older map than the fog was loaded for
  const newer = now.current.map.id === map.id && now.current.map.map.handle.revision > map.map.handle.revision;
  now.current = { access, map: newer ? now.current.map : map };
  const { id } = map;

  useEffect(() => {
    let active = true;
    let keeper: FogKeeper<GroupFog> | null = null;
    /** Groups whose players have got their keys from here */
    const given = new Set<string>();
    void loadGroupFogs(now.current.access, now.current.map)
      .then(({ fogs, locked }) => {
        if (!active) return;
        keeper = openKeeper<GroupFog>(fogs, {
          load: async () => {
            const newest = await newestMap(now.current.access, now.current.map);
            if (newest) now.current = { ...now.current, map: newest };
            return (await loadGroupFogs(now.current.access, now.current.map)).fogs;
          },
          step: async (changes) => {
            const stored = await storeFogs(now.current.access, now.current.map, changes);
            const first = stored.filter(({ group, fog, head }) => fog.files.length > 0 && head.handle.visibility === 'gm' && !given.has(group));
            if (first.length > 0) {
              for (const { group } of first) given.add(group);
              // The stroke is stored either way; `AudienceAutomat` tries again
              void reconcileViewAudiences(now.current.access).catch((err: unknown) => console.error('[maps] Showing uncovered parts failed:', err instanceof Error ? err.name : 'unknown'));
            }
            return stored;
          },
          covered: () => coveredMask(now.current.map.map.payload.picture),
          isConflict: isFogConflict,
          onChange: () => active && setVersion((count) => count + 1),
        });
        setOpened({ keeper, locked });
        // What a closed page left half done, and views of an older picture
        keeper.goOn();
      })
      .catch((err: unknown) => {
        console.error('[maps] Loading the fog failed:', err instanceof Error ? err.name : 'unknown');
        if (active) setOpened('failed');
      });
    return () => {
      active = false;
      keeper?.close();
    };
  }, [id]);

  const reload = useCallback(() => {
    if (opened && opened !== 'failed') opened.keeper.reload().catch((err: unknown) => console.error('[maps] Following the fog failed:', err instanceof Error ? err.name : 'unknown'));
  }, [opened]);
  useRealtime(access.campaignId, LIVE_TABLES, reload, { enabled: opened !== null && opened !== 'failed', throttleMs: 1500 });
  return opened && opened !== 'failed' ? { ...opened, version } : opened;
}
