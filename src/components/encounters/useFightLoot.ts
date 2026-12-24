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
import { loadOpponentFacts } from '../../lib/encounters/opponents';
import { computeReward, rewardXp } from '../../lib/encounters/reward';
import type { EncounterState } from '../../lib/encounters/state';
import { storeLootPrefill } from '../../lib/items/lootPrefill';
import type { MonsterData } from '../../lib/srd/schema';
import type { OpenEncountersProps } from './encounterPages';
import type { useLootContext } from './useLootContext';

type LootContext = ReturnType<typeof useLootContext>;

/** SRD items by the names stat blocks use for them */
export const srdItemsOf = (lootContext: LootContext) => (lootContext?.items ?? []).flatMap((item) => (item.slug ? [{ slug: item.slug, name: item.englishName }] : []));

export function useFightLoot({ campaignId, campaignBase, identity }: OpenEncountersProps, keys: CampaignKeys | null, lootContext: LootContext) {
  /** XP, gear and values of the defeated opponents (SRD monsters and campaign creatures) */
  const defeatedFacts = useCallback(
    async (state: EncounterState, campaignKeys: CampaignKeys) => {
      const defeated = state.combatants.filter((item) => item.kind !== 'pc' && item.side === 'enemies' && item.health === 'defeated');
      const srdItems = srdItemsOf(lootContext);
      const creatureIds = new Set(defeated.flatMap((item) => (item.source?.startsWith('creature:') ? [item.source.slice('creature:'.length)] : [])));
      const creatures = new Map<string, Partial<MonsterData>>();
      if (creatureIds.size > 0) {
        const rows = (await fetchCampaignContent(campaignId, ['creature'])).filter((row) => creatureIds.has(row.id));
        for (const row of rows) {
          const opened = await openCampaignContent(LIBRARY_CONTENT, row, campaignKeys, identity).catch(() => null);
          if (opened?.ok && opened.value.kind === 'creature') creatures.set(row.id, opened.value.payload.data as Partial<MonsterData>);
        }
      }
      return { defeated, facts: await loadOpponentFacts(defeated.flatMap((item) => (item.source ? [item.source] : [])), creatures, srdItems) };
    },
    [identity, campaignId, lootContext],
  );

  /** XP the end event carries for the end screen (plan G7) */
  const countXp = useCallback(
    async (state: EncounterState) => {
      if (!keys) return null;
      const { defeated, facts } = await defeatedFacts(state, keys);
      return rewardXp({ defeated: defeated.map((item) => ({ pid: item.pid, source: item.source })), plan: state.reward, facts: (source) => facts.get(source) ?? null });
    },
    [keys, defeatedFacts],
  );

  const prepareLoot = useCallback(
    async (state: EncounterState, result?: EncounterResult) => {
      if (!keys) return;
      const { defeated, facts } = await defeatedFacts(state, keys);
      const reward = computeReward({
        defeated: defeated.map((item) => ({ pid: item.pid, source: item.source })),
        plan: state.reward,
        facts: (source) => facts.get(source) ?? null,
        stages: lootContext?.stages ?? [],
        isArmor: (ref) => lootContext?.byRef.get(ref)?.armor ?? false,
        pool: lootContext?.items ?? [],
        random: () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32,
        ...(lootContext?.wearAuto
          ? {
              wear: {
                attacks: state.attacks,
                durability: (ref: string) => lootContext.byRef.get(ref)?.durability ?? null,
                weaponName: (ref: string) => (lootContext.byRef.get(ref)?.weapon ? (lootContext.byRef.get(ref)?.label ?? null) : null),
              },
            }
          : {}),
      });
      const characters = [...new Set(state.combatants.flatMap((item) => (item.kind === 'pc' && item.characterId ? [item.characterId] : [])))];
      // A defeat hands over the XP of the defeated opponents only; penalties are a separate distribution
      const lost = result === 'defeat';
      storeLootPrefill(campaignId, {
        v: 1,
        title: state.title,
        characters,
        xp: reward.xp,
        gear: [],
        ...(!lost && reward.items.length > 0 ? { items: reward.items } : {}),
        ...(!lost && Object.keys(reward.coins).length > 0 ? { coins: reward.coins } : {}),
        ...(!lost && reward.trinket ? { trinkets: [reward.trinket] } : {}),
        ...(result ? { result } : {}),
      });
      window.location.assign(`${campaignBase}/players/distribute?loot=1`);
    },
    [keys, campaignId, campaignBase, lootContext, defeatedFacts],
  );

  return { countXp, prepareLoot };
}
