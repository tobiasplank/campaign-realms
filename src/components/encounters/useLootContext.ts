/**
 * What the loot step of the encounter wizard needs, loaded once in the DM's
 * browser: every item of the campaign (SRD items as the campaign has them
 * plus campaign items) with name, price, rarity and use, and the stages of
 * the item condition house rule (empty while it is off).
 */
import { useEffect, useMemo, useState } from 'react';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/encounters';
import '../../i18n/parts/items';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { Identity } from '../../lib/crypto/identity';
import type { ContentSource } from '../../lib/rules/srd521/content';
import { stageName, type ConditionStage } from '../../lib/items/conditions';
import type { PoolItem } from '../../lib/encounters/lootGenerator';
import type { LootLine } from '../../lib/encounters/prepared';
import { whenIdle } from '../../lib/ui/whenIdle';

export interface LootItemOption extends PoolItem {
  label: string;
  /** SRD slug (gear of stat blocks is matched by English name) */
  slug?: string;
  englishName: string;
  armor: boolean;
  weapon: boolean;
  /** Uses per stage under automatic wear; null when the item doesn't wear */
  durability: number | null;
}

/** What is loaded: the items and the item condition house rule */
export type LootItems = Pick<LootContext, 'items' | 'stages' | 'defaultStage' | 'wearAuto'>;

export interface LootContext {
  items: LootItemOption[];
  byRef: ReadonlyMap<string, LootItemOption>;
  /** Item condition stages in force; empty while the house rule is off */
  stages: readonly ConditionStage[];
  /** Stage of lines without one; null while the house rule is off */
  defaultStage: string | null;
  /** Items wear by use (house rule with automatic wear): monster gear wears in the fight (phase E5) */
  wearAuto: boolean;
  /** "Scimitar (Worn)" */
  lineLabel: (line: LootLine) => string;
  stageLabel: (id: string) => string;
}

export function useLootContext(
  campaignId: string,
  keys: CampaignKeys | null,
  identity: Identity,
  sources: readonly ContentSource[],
  dictionary: TranslationDictionary,
  lang: string,
): LootContext | null {
  const [loaded, setLoaded] = useState<LootItems | null>(null);

  // The code that names every item of the campaign: there before a fight ends, never in the way of the page
  useEffect(() => whenIdle(() => void import('./lootItems').catch(() => undefined)), []);

  useEffect(() => {
    if (!keys) return;
    let active = true;
    void (async () => {
      const { loadLootItems } = await import('./lootItems');
      const items = await loadLootItems(campaignId, keys, identity, sources, dictionary, lang);
      if (active) setLoaded(items);
    })().catch((err) => console.error('[encounters] Loading the items failed:', err));
    return () => {
      active = false;
    };
  }, [campaignId, keys, identity, sources, dictionary, lang]);

  return useMemo(() => {
    if (!loaded) return null;
    const byRef = new Map(loaded.items.map((item) => [item.ref, item]));
    const stageLabel = (id: string) => {
      const stage = loaded.stages.find((entry) => entry.id === id);
      return stage ? stageName(stage, dictionary.itemConditions.stages) : id;
    };
    const lineLabel = (line: LootLine) => {
      const name = byRef.get(line.ref)?.label ?? dictionary.encounters.loot.unknownItem;
      return line.condition && loaded.stages.length > 0 ? `${name} (${stageLabel(line.condition)})` : name;
    };
    return { ...loaded, byRef, lineLabel, stageLabel };
  }, [loaded, dictionary]);
}
