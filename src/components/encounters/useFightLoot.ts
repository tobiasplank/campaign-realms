/**
 * Loot and Experience Points of a fight for DM roles (phases L4, E2; split
 * from EncountersApp.tsx, fix plan documentation/20261223_audit_2a_fixplan.md,
 * S9): the XP the end event carries, and the way to the distribution page with
 * planned loot or the gear of the defeated, extra loot and the generator in
 * automatic mode. DM roles confirm it there before players get anything.
 */
import { useCallback } from 'react';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { EncounterResult } from '../../lib/encounters/events';
import { loadOpponentFacts, NO_GEAR } from '../../lib/encounters/opponents';
import { rewardXp } from '../../lib/encounters/reward';
import type { EncounterState } from '../../lib/encounters/state';
import type { LootFight } from '../../lib/items/lootPrefill';
import { codeFile } from '../../lib/ui/codeFile';
import { defeatedCreatures, defeatedOf, sourcesOf } from './defeated';
import { lootHref, type OpenEncountersProps } from './encounterPages';
import type { LootContext } from './useLootContext';

/** `loadItems` waits for the items of the campaign and rejects when they can't be had: loot is never worked out without them */
export function useFightLoot({ campaignId, campaignBase, identity, sources: rules, dictionary }: OpenEncountersProps, keys: CampaignKeys | null, loadItems: () => Promise<LootContext>) {
  /** XP the end event carries for the end screen (plan G7) */
  const countXp = useCallback(
    async (state: EncounterState) => {
      if (!keys) return null;
      const defeated = defeatedOf(state);
      const sources = sourcesOf(defeated);
      const facts = await loadOpponentFacts(sources, await defeatedCreatures(campaignId, identity, sources, keys), NO_GEAR);
      return rewardXp({ defeated: defeated.map((item) => ({ pid: item.pid, source: item.source })), plan: state.reward, facts: (source) => facts.get(source) ?? null });
    },
    [keys, campaignId, identity],
  );

  const prepareLoot = useCallback(
    async (state: EncounterState, fight: LootFight, result?: EncounterResult) => {
      if (!keys) return;
      const defeated = defeatedOf(state);
      const sources = sourcesOf(defeated);
      // With the items comes the code that works the loot out (lootHandoff.ts)
      const [{ handOverLoot }, items, creatures] = await Promise.all([codeFile(() => import('./lootItems')), loadItems(), defeatedCreatures(campaignId, identity, sources, keys)]);
      await handOverLoot({ campaignId, keys, identity, sources: rules, dictionary, state, fight, result, defeated, creatures, items });
      window.location.assign(lootHref(campaignBase));
    },
    [keys, campaignId, campaignBase, identity, rules, dictionary, loadItems],
  );

  return { countXp, prepareLoot };
}
