/**
 * The maps a fight can be put on, with the figures that already stand there
 * (plan 20261227_plan_map_figures.md, section 4.1). For DM roles.
 */
import type { FogAccess } from '../fog/store';
import { loadMaps, type OpenMap } from '../marksStore';
import { fetchBoardList } from './client';
import type { Figure } from './figure';
import { loadFigures } from './store';

export interface FightMap {
  open: OpenMap;
  /** Null when they can't be read here, then nothing can be placed either */
  figures: readonly Figure[] | null;
}

export async function loadFightMaps(access: FogAccess): Promise<FightMap[]> {
  const [{ maps }, boards] = await Promise.all([loadMaps(access.campaignId, access.keys, access.identity), fetchBoardList(access.campaignId)]);
  const used = new Set(boards.map(({ map }) => map));
  return Promise.all(
    maps.map(async (open): Promise<FightMap> => {
      if (!used.has(open.id)) return { open, figures: [] };
      try {
        return { open, figures: (await loadFigures(access, open))?.figures ?? [] };
      } catch (err) {
        console.error('[maps] Reading the figures of a map failed:', err instanceof Error ? err.name : 'unknown');
        return { open, figures: null };
      }
    }),
  );
}
