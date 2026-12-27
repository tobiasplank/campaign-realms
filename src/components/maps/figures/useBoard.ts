/** The figures of a map in a DM's hands (plan 20261227_plan_map_figures.md, step 3): loading, changing, following others */
import { useCallback, useEffect, useRef, useState } from 'react';
import { FogRequestError } from '../../../lib/maps/fog/client';
import { openHand, type FigureHand } from '../../../lib/maps/figures/hand';
import { FiguresFullError, type ReadBoard } from '../../../lib/maps/figures/step';
import { loadFigures, saveFigures } from '../../../lib/maps/figures/store';
import type { OpenMap } from '../../../lib/maps/marksStore';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import type { MapAccess } from '../OpenMapPage';

const LIVE_TABLES = ['campaign_map_boards', 'campaign_map_fogs', 'campaign_party_members'] as const;

/** Null while they load, and for players, who have no board. `version` counts up with every change. */
export function useBoard(access: MapAccess, open: OpenMap | null, onFull: () => void): { hand: FigureHand<ReadBoard> | null; version: number; failed: boolean } {
  const [hand, setHand] = useState<FigureHand<ReadBoard> | null>(null);
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState(0);
  const now = useRef({ access, open, onFull });
  now.current = { access, open, onFull };
  const id = open?.id ?? null;
  useEffect(() => {
    if (id === null) return;
    let active = true;
    let opened: FigureHand<ReadBoard> | null = null;
    const load = async () => (now.current.open ? loadFigures(now.current.access, now.current.open) : null);
    setFailed(false);
    load()
      .then((first) => {
        if (!active || !first) return;
        opened = openHand<ReadBoard>(first, {
          load,
          save: async (changes) => {
            if (!now.current.open) throw new FogRequestError(404, '');
            return saveFigures(now.current.access, now.current.open, changes);
          },
          isRefused: (err) => err instanceof FiguresFullError,
          onRefused: () => now.current.onFull(),
          onChange: () => active && setVersion((count) => count + 1),
        });
        setHand(opened);
      })
      .catch((err: unknown) => {
        console.error('[maps] Loading the figures failed:', err instanceof Error ? err.name : 'unknown');
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      opened?.close();
      setHand(null);
    };
  }, [id]);
  const reload = useCallback(() => hand?.reload().catch((err: unknown) => console.error('[maps] Following the figures failed:', err instanceof Error ? err.name : 'unknown')), [hand]);
  useRealtime(access.campaignId, LIVE_TABLES, () => void reload(), { enabled: hand !== null, throttleMs: 300, catchUp: true });
  return { hand, version, failed };
}
