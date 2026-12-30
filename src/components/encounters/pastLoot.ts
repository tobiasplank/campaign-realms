/**
 * The way from a past fight to the distribution of its loot and Experience
 * Points (plan 20261221_plan_next_stage/02_interface_polish.md, phase 3):
 * worked out from the events still stored, as at the end of the fight. Loaded
 * when a DM role asks for it.
 */
import type { TranslationDictionary } from '../../i18n/en';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { Identity } from '../../lib/crypto/identity';
import { readsAll } from '../../lib/encounters/client';
import { stateOf } from '../../lib/encounters/openedFights';
import { loadEndedEncounter } from '../../lib/encounters/pastFights';
import type { EncounterReport } from '../../lib/encounters/report';
import type { ContentSource } from '../../lib/rules/srd521/content';
import { defeatedCreatures, defeatedOf, sourcesOf } from './defeated';
import { lootByHand, type LootPrefill } from '../../lib/items/lootPrefill';
import { handOverLoot, loadLootItems } from './lootItems';
import { lootContextOf } from './useLootContext';

export interface PastLootInput {
  campaignId: string;
  keys: CampaignKeys;
  identity: Identity;
  sources: readonly ContentSource[];
  dictionary: TranslationDictionary;
  lang: string;
}

/**
 * `ready`: the loot is left for the distribution page. `gone`: the events of
 * the fight are deleted; `byHand` opens the page without a reward, and what is
 * handed out there settles the fight. `locked`: this browser lacks a key for some
 */
export type PastLootOutcome = { state: 'ready' | 'locked' } | { state: 'gone'; byHand: LootPrefill };

export async function preparePastLoot({ campaignId, keys, identity, sources, dictionary, lang }: PastLootInput, fightId: string, report: Pick<EncounterReport, 'title' | 'result' | 'fighters'> | undefined): Promise<PastLootOutcome> {
  const loaded = await loadEndedEncounter(campaignId, fightId, identity);
  const fight = { id: fightId, known: loaded.loot?.distributionId ?? null };
  const gone = (): PastLootOutcome => ({ state: 'gone', byHand: lootByHand(fight, report) });
  if (loaded.events.length === 0 && loaded.locked === 0) return gone();
  if (!readsAll(loaded)) return { state: 'locked' };
  const state = stateOf(loaded);
  // The oldest events go first, and with them who fought
  if (state.combatants.length === 0) return gone();
  const defeated = defeatedOf(state);
  const [items, creatures] = await Promise.all([loadLootItems(campaignId, keys, identity, sources, dictionary, lang), defeatedCreatures(campaignId, identity, sourcesOf(defeated), keys)]);
  // Title and result as a DM role changed them since
  await handOverLoot({
    campaignId,
    keys,
    identity,
    sources,
    dictionary,
    state: report ? { ...state, title: report.title } : state,
    fight,
    result: (report ? report.result : state.result) ?? undefined,
    defeated,
    creatures,
    items: lootContextOf(items, dictionary),
  });
  return { state: 'ready' };
}
