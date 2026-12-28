/**
 * Fights that are over but whose fighters still stand on a map (plan
 * 20261227_plan_map_figures.md, section 4.1): who they were, so that an NPC
 * comes into the next fight with the figure it has instead of a second one.
 * For DM roles.
 */
import type { Identity } from '../../crypto/identity';
import { EncounterError } from '../../encounters/client';
import { stateOf } from '../../encounters/openedFights';
import { loadEndedEncounter } from '../../encounters/pastFights';
import type { FightsOver } from './lineup';

/** Those of `ids` that are over. A paused one goes on later and is left out, like one nobody can say it of; a deleted one is over, but nobody knows any more who was in it. */
export async function loadFightsOver(campaignId: string, ids: readonly string[], identity: Identity): Promise<FightsOver> {
  const all = await Promise.all(
    ids.map(async (id): Promise<FightsOver> => {
      try {
        const loaded = await loadEndedEncounter(campaignId, id, identity);
        if (loaded.ended?.id !== id) return new Map();
        const { combatants, left } = stateOf(loaded);
        return new Map([[id, [...combatants, ...left]]]);
      } catch (err) {
        if (err instanceof EncounterError && err.status === 404) return new Map([[id, []]]);
        console.error('[maps] Loading a fight from before failed:', err instanceof Error ? err.name : 'unknown');
        return new Map();
      }
    }),
  );
  return new Map(all.flatMap((one) => [...one]));
}
