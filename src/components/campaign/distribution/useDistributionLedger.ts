/**
 * Everything the tab "Distribution" shows, loaded once for its two views
 * (AGENTS.md [ARCH-7]): the overview of the text items (plan
 * 20261221_plan_next_stage/06_text_items.md, phase 4) and the log. DM roles
 * only: opened with the DM key.
 */
import { useCallback, useEffect, useState } from 'react';
import type { Locale } from '../../../i18n';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/players';
import type { Identity } from '../../../lib/crypto/identity';
import { ensureCampaignKeys, type CampaignKeys } from '../../../lib/campaign/keys';
import { openCharacterCards } from '../../../lib/campaign/characterCards';
import type { CurrencyBook } from '../../../lib/campaign/currency';
import { loadCurrencyBook } from '../../../lib/campaign/currencyStore';
import type { HeldItem, ItemChange } from '../../../lib/campaign/inventory';
import { fetchAllInventory, openInventory, type OpenedEntry, type UnreadEntry } from '../../../lib/campaign/inventoryStore';
import { loadCharacterBases, type StartingEquipment } from '../../../lib/campaign/startingEquipment';
import { loadCampaignContext, type CampaignContext } from '../../../lib/characters/campaignContext';
import type { CampaignCharacterRecord } from '../../../lib/characters/wire';
import { activeStages, type ConditionSettings } from '../../../lib/items/conditions';
import { loadConditionSettings } from '../../../lib/items/conditionStore';
import { exchangeItems, type ExchangeItems } from '../../../lib/items/exchangeItems';
import { textBoard, type TextBoard } from '../../../lib/items/textBoard';
import { loadTextNotes } from '../../../lib/items/textNotesStore';
import { fetchNpcs, openNpcSection } from '../../../lib/npcs/client';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import type { ContentSource } from '../../../lib/rules/srd521/content';
import { formatMessage } from '../../../lib/ui/format';
import { createRulesLabels } from '../../character/labels';
import type { PartyData } from '../workspace/usePartyData';
import { withConditionLabels } from './shared';

export interface DistributionLedger {
  keys: CampaignKeys;
  entries: OpenedEntry[];
  unreadable: number;
  /** Ledger keys of the holders with unreadable entries */
  unreadableHolders: string[];
  unread: UnreadEntry[];
  /** Characters whose holdings can't be told because currencies, conditions or their rules content can't be read; null: nobody's can */
  uncertain: ReadonlySet<string> | null;
  book: CurrencyBook;
  conditions: ConditionSettings | null;
  equipment: Map<string, StartingEquipment>;
  context: CampaignContext;
  items: ExchangeItems;
  /** Null when the notes of the DM roles can't be read: the log still shows */
  board: TextBoard | null;
  /** Names of characters and NPCs by id */
  names: Map<string, string>;
  labelOf: (item: HeldItem | ItemChange) => string;
}

const LIVE = ['campaign_inventory_entries', 'campaign_content'] as const;

export function useDistributionLedger(campaignId: string, identity: Identity, records: CampaignCharacterRecord[], sources: ContentSource[], dictionary: TranslationDictionary, lang: Locale): { ledger: DistributionLedger | null; failed: boolean; reload: () => void } {
  const [ledger, setLedger] = useState<DistributionLedger | null>(null);
  const [failed, setFailed] = useState(false);
  const [run, setRun] = useState(0);
  const reload = useCallback(() => setRun((value) => value + 1), []);
  useRealtime(campaignId, LIVE, reload, { throttleMs: 1500 });

  useEffect(() => {
    let active = true;
    (async (): Promise<DistributionLedger> => {
      const keys = await ensureCampaignKeys(campaignId, identity);
      const [response, { book, unreadable: bookUnread }, cards, context, stages, notes, npcs] = await Promise.all([
        fetchAllInventory(campaignId),
        loadCurrencyBook(campaignId, keys, identity),
        openCharacterCards(campaignId, records, identity),
        loadCampaignContext(campaignId, keys, identity),
        loadConditionSettings(campaignId, keys, identity)
          .catch(() => null),
        loadTextNotes(campaignId, keys, identity).catch((err) => {
          console.error('[text items] Loading the notes failed:', err);
          return null;
        }),
        fetchNpcs(campaignId),
      ]);
      const conditions = stages?.settings ?? null;
      const names = new Map([...cards].map(([id, card]) => [id, card.name]));
      const [opened, bases] = await Promise.all([
        openInventory(campaignId, response, { kind: 'dm', keys }),
        loadCharacterBases(campaignId, records, keys, identity, sources, context),
        ...npcs.records.map(async (record) => {
          const card = await openNpcSection(record, 'card', npcs, keys, identity).catch(() => null);
          if (card?.ok) names.set(record.id, card.value.name);
        }),
      ]);
      const equipment = new Map([...bases].map(([id, base]) => [id, base.equipment]));
      const items = exchangeItems(sources, context);
      const labels = createRulesLabels(dictionary, lang, items.content);
      const { entries, unreadable, unreadableHolders, unread } = opened;
      return {
        keys,
        entries,
        unreadable,
        unreadableHolders,
        unread,
        uncertain: !keys.keys.campaign || bookUnread || !stages || stages.unreadable || context.library.unreadable.some((row) => row.reason === 'no-key') ? null : new Set([...bases].flatMap(([id, base]) => (base.incomplete ? [id] : []))),
        book,
        conditions,
        equipment,
        context,
        items,
        board: notes && textBoard({ entries, equipment, book, conditions, notes: notes.notes }),
        names,
        labelOf: withConditionLabels((item) => ('ref' in item ? labels.entry('item', item.ref) : item.name), activeStages(conditions), dictionary),
      };
    })()
      .then((next) => {
        if (!active) return;
        setLedger(next);
        setFailed(false);
      })
      .catch((err) => {
        console.error('[distribution] Loading the ledger failed:', err);
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [campaignId, identity, records, sources, dictionary, lang, run]);

  return { ledger, failed, reload };
}

/** Name of a character, NPC or party storage by its ledger key */
export function holderNames(ledger: DistributionLedger, parties: PartyData, dictionary: TranslationDictionary): (holder: string) => string {
  return (holder) => {
    if (!holder.startsWith('party:')) return ledger.names.get(holder) ?? dictionary.roster.unknownCharacter;
    const party = parties.parties.find((entry) => entry.id === holder.slice('party:'.length));
    return formatMessage(dictionary.distribution.storageOf, { party: party ? parties.nameOf(party.name) : '' });
  };
}
