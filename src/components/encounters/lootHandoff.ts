/**
 * Works out what a won fight yields and leaves it for the distribution page
 * (phase L4; split from useFightLoot.ts). Loaded with the items of the
 * campaign (`lootItems.ts`): only the end of a fight needs it.
 */
import type { TranslationDictionary } from '../../i18n/en';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { Identity } from '../../lib/crypto/identity';
import { playerView } from '../../lib/encounters/conceal';
import type { EncounterResult } from '../../lib/encounters/events';
import { computeReward, plannedLoot } from '../../lib/encounters/fightReward';
import { srdItemSlugs } from '../../lib/encounters/gear';
import { loadOpponentFacts } from '../../lib/encounters/opponents';
import { gaveReward } from '../../lib/encounters/pastReward';
import type { Combatant, EncounterState } from '../../lib/encounters/state';
import { storeLootPrefill, type LootFight } from '../../lib/items/lootPrefill';
import type { ContentSource } from '../../lib/rules/srd521/content';
import type { MonsterData } from '../../lib/srd/schema';
import { codeFile } from '../../lib/ui/codeFile';
import type { LootContext } from './useLootContext';

export interface FightLoot {
  campaignId: string;
  keys: CampaignKeys;
  identity: Identity;
  /** Rules content as the page loads it */
  sources: readonly ContentSource[];
  dictionary: TranslationDictionary;
  state: EncounterState;
  fight: LootFight;
  result: EncounterResult | undefined;
  defeated: readonly Combatant[];
  /** The values of campaign creatures among the defeated */
  creatures: Map<string, Partial<MonsterData>>;
  items: LootContext;
}

export async function handOverLoot({ campaignId, keys, identity, sources, dictionary, state, fight, result, defeated, creatures, items }: FightLoot): Promise<void> {
  // A defeat hands over the XP of the defeated opponents only; penalties are a separate distribution
  const lost = result === 'defeat';
  const npcs = lost ? [] : defeated.filter((item) => item.npcId);
  const npcIds = [...new Set(npcs.flatMap((item) => item.npcId ?? []))];
  const [facts] = await Promise.all([
    loadOpponentFacts(defeated.flatMap((item) => (item.source ? [item.source] : [])), creatures, srdItemSlugs(items.items)),
    // An NPC nobody has looked at yet gets its gear now; without it the loot still holds everything else
    npcIds.length > 0 &&
      codeFile(() => import('./npcGear'))
        .then(({ fillFightGear }) => fillFightGear(campaignId, keys, identity, sources, dictionary, npcIds))
        .catch((err: unknown) => console.error('[encounters] Filling the inventories failed:', err instanceof Error ? err.name : 'unknown')),
  ]);
  const reward = computeReward({
    defeated: defeated.map((item) => ({ pid: item.pid, source: item.source })),
    plan: state.reward,
    facts: (source) => facts.get(source) ?? null,
    stages: items.stages,
    isArmor: (ref) => items.byRef.get(ref)?.armor ?? false,
    pool: items.items,
    random: () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32,
    ...(items.wearAuto
      ? {
          wear: {
            attacks: state.attacks,
            durability: (ref: string) => items.byRef.get(ref)?.durability ?? null,
            weaponName: (ref: string) => (items.byRef.get(ref)?.weapon ? (items.byRef.get(ref)?.label ?? null) : null),
          },
        }
      : {}),
  });
  const characters = [...new Set(state.combatants.flatMap((item) => (item.kind === 'pc' && item.characterId ? [item.characterId] : [])))];
  storeLootPrefill(campaignId, {
    v: 1,
    title: state.title,
    characters,
    xp: reward.xp,
    gear: [],
    ...(!lost && reward.items.length > 0 ? { items: reward.items } : {}),
    ...(!lost && Object.keys(reward.coins).length > 0 ? { coins: reward.coins } : {}),
    ...(!lost && reward.trinket ? { trinkets: [reward.trinket] } : {}),
    ...(npcIds.length > 0 ? { npcs: { ids: npcIds, planned: plannedLoot(state.reward, new Set(npcs.map((item) => item.pid))) } } : {}),
    ...(result ? { result } : {}),
    fight,
    // The past fights go by the report, which knows what the players saw
    ...(fight.known === null && gaveReward(result, playerView(state).combatants) ? { stillOffered: true as const } : {}),
  });
}
