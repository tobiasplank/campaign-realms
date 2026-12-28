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
  const [{ maps }, used] = await Promise.all([loadMaps(access.campaignId, access.keys, access.identity), mapsWithFigures(access.campaignId)]);
  return readAll(access, maps, used);
}

/** Only maps with figures; none is opened when there are none */
export async function loadUsedMaps(access: FogAccess): Promise<FightMap[]> {
  const used = await mapsWithFigures(access.campaignId);
  if (used.size === 0) return [];
  const { maps } = await loadMaps(access.campaignId, access.keys, access.identity);
  return readAll(access, maps.filter(({ id }) => used.has(id)), used);
}

const mapsWithFigures = async (campaignId: string): Promise<ReadonlySet<string>> => new Set((await fetchBoardList(campaignId)).map(({ map }) => map));

const readAll = (access: FogAccess, maps: readonly OpenMap[], used: ReadonlySet<string>): Promise<FightMap[]> =>
  Promise.all(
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
