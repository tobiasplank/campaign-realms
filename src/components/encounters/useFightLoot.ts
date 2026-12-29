/**
 * Loot and Experience Points of a fight for DM roles (phases L4, E2; split
 * from EncountersApp.tsx, fix plan documentation/20261223_audit_2a_fixplan.md,
 * S9): the XP the end event carries, and the way to the distribution page with
 * planned loot or the gear of the defeated, extra loot and the generator in
 * automatic mode. DM roles confirm it there before players get anything.
 */
import { useCallback } from 'react';
import type { CampaignKeys } from '../../lib/campaign/keys';
import { fetchCampaignContent, openCampaignContent } from '../../lib/campaignContent/client';
import { LIBRARY_CONTENT } from '../../lib/campaignContent/kinds';
import type { EncounterResult } from '../../lib/encounters/events';
import { loadOpponentFacts, NO_GEAR } from '../../lib/encounters/opponents';
import { rewardXp } from '../../lib/encounters/reward';
import type { EncounterState } from '../../lib/encounters/state';
import { storeLootPrefill, type LootFight } from '../../lib/items/lootPrefill';
import type { MonsterData } from '../../lib/srd/schema';
import { codeFile } from '../../lib/ui/codeFile';
import type { OpenEncountersProps } from './encounterPages';
import type { LootContext } from './useLootContext';

const defeatedOf = (state: EncounterState) => state.combatants.filter((item) => item.kind !== 'pc' && item.side === 'enemies' && item.health === 'defeated');
const sourcesOf = (defeated: readonly { source: string | null }[]) => defeated.flatMap((item) => (item.source ? [item.source] : []));

/** `loadItems` waits for the items of the campaign and rejects when they can't be had: loot is never worked out without them */
export function useFightLoot({ campaignId, campaignBase, identity, sources: rules, dictionary }: OpenEncountersProps, keys: CampaignKeys | null, loadItems: () => Promise<LootContext>) {
  /** The values of campaign creatures among the defeated */
  const defeatedCreatures = useCallback(
    async (sources: readonly string[], campaignKeys: CampaignKeys) => {
      const creatureIds = new Set(sources.flatMap((source) => (source.startsWith('creature:') ? [source.slice('creature:'.length)] : [])));
      const creatures = new Map<string, Partial<MonsterData>>();
      if (creatureIds.size > 0) {
        const rows = (await fetchCampaignContent(campaignId, ['creature'])).filter((row) => creatureIds.has(row.id));
        for (const row of rows) {
          const opened = await openCampaignContent(LIBRARY_CONTENT, row, campaignKeys, identity).catch(() => null);
          if (opened?.ok && opened.value.kind === 'creature') creatures.set(row.id, opened.value.payload.data as Partial<MonsterData>);
        }
      }
      return creatures;
    },
    [identity, campaignId],
  );

  /** XP the end event carries for the end screen (plan G7) */
  const countXp = useCallback(
    async (state: EncounterState) => {
      if (!keys) return null;
      const defeated = defeatedOf(state);
      const sources = sourcesOf(defeated);
      const facts = await loadOpponentFacts(sources, await defeatedCreatures(sources, keys), NO_GEAR);
      return rewardXp({ defeated: defeated.map((item) => ({ pid: item.pid, source: item.source })), plan: state.reward, facts: (source) => facts.get(source) ?? null });
    },
    [keys, defeatedCreatures],
  );

  const prepareLoot = useCallback(
    async (state: EncounterState, fight: LootFight, result?: EncounterResult) => {
      if (!keys) return;
      const sources = sourcesOf(defeatedOf(state));
      // With the items comes the code that works the loot out
      const [{ fightLoot }, items, creatures] = await Promise.all([codeFile(() => import('./lootItems')), loadItems(), defeatedCreatures(sources, keys)]);
      storeLootPrefill(campaignId, await fightLoot({ campaignId, keys, identity, sources: rules, dictionary, state, defeated: defeatedOf(state), items, creatures, fight, result }));
      window.location.assign(`${campaignBase}/players/distribute?loot=1`);
    },
    [keys, campaignId, campaignBase, identity, rules, dictionary, loadItems, defeatedCreatures],
  );

  return { countXp, prepareLoot };
}
