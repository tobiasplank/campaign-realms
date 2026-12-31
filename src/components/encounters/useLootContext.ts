/**
 * What the loot step of the encounter wizard needs, loaded once in the DM's
 * browser: every item of the campaign (SRD items as the campaign has them
 * plus campaign items) with name, price, rarity and use, and the stages of
 * the item condition house rule (empty while it is off).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/encounters';
import '../../i18n/parts/items';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { Identity } from '../../lib/crypto/identity';
import type { ContentSource } from '../../lib/rules/srd521/content';
import { stageName, type ConditionStage } from '../../lib/items/conditions';
import type { PoolItem } from '../../lib/encounters/lootGenerator';
import type { CardKind } from '../../lib/items/cards';
import type { SrdImage } from '../../lib/srd/overrides';
import type { LootLine } from '../../lib/encounters/prepared';
import { codeFile, CodeFileError } from '../../lib/ui/codeFile';
import { whenIdle } from '../../lib/ui/whenIdle';

export interface LootItemOption extends PoolItem {
  label: string;
  /** The campaign disabled it: loot that names it keeps it, nothing offers it */
  disabled?: true;
  /** SRD slug (gear of stat blocks is matched by it) */
  slug?: string;
  /** Its picture, or the symbol of its kind */
  image: SrdImage | null;
  kind: CardKind;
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

export interface AskedLootContext {
  /** Null while it loads and after a failure */
  context: LootContext | null;
  /** Why there is none: the data can be asked for again, a missing file of the page needs the page loaded again */
  failed: 'items' | 'code' | null;
  retry: () => void;
  /** For work that must not go on without the items: waits for them, asks again after a failure, and rejects when they can't be had */
  load: () => Promise<LootContext>;
}

export function lootContextOf(loaded: LootItems, dictionary: TranslationDictionary): LootContext {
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
}

/** `wanted`: something on the page shows the items; otherwise they load once `load` asks */
export function useLootContext(
  campaignId: string,
  keys: CampaignKeys | null,
  wanted: boolean,
  identity: Identity,
  sources: readonly ContentSource[],
  dictionary: TranslationDictionary,
  lang: string,
): AskedLootContext {
  const [answer, setAnswer] = useState<Pick<AskedLootContext, 'context' | 'failed'>>({ context: null, failed: null });
  const [attempt, setAttempt] = useState(0);

  // The code that names every item of the campaign: there before a fight ends, never in the way of the page
  useEffect(() => whenIdle(() => void import('./lootItems').catch(() => undefined)), []);

  // One request for everybody who asks, and a new one after a failure
  const load = useMemo(() => {
    let request: Promise<LootContext> | null = null;
    return () =>
      (request ??= (async () => {
        if (!keys) throw new Error('No campaign keys');
        const { loadLootItems } = await codeFile(() => import('./lootItems'));
        return lootContextOf(await loadLootItems(campaignId, keys, identity, sources, dictionary, lang), dictionary);
      })().catch((err: unknown) => {
        request = null;
        throw err;
      }));
  }, [campaignId, keys, identity, sources, dictionary, lang]);

  useEffect(() => {
    if (!keys || !wanted) return;
    let active = true;
    load().then(
      (context) => active && setAnswer({ context, failed: null }),
      (err: unknown) => {
        console.error('[encounters] Loading the items failed:', err);
        if (active) setAnswer({ context: null, failed: err instanceof CodeFileError ? 'code' : 'items' });
      },
    );
    return () => {
      active = false;
    };
  }, [keys, wanted, load, attempt]);

  const retry = useCallback(() => {
    setAnswer({ context: null, failed: null });
    setAttempt((count) => count + 1);
  }, []);
  return { ...answer, retry, load };
}
