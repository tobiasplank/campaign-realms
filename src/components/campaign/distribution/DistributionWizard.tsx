/**
 * Distribution wizard (plan 20261211, section 3, phase P2c).
 *
 * DM roles give or take Experience Points, coins and items for characters
 * and party storages; party leaders hand out from their party's storage to
 * its members. Five steps: recipients, Experience Points, coins, items and
 * a review with every holder's holdings before and after.
 *
 * Shares: everyone the same, or a split (evenly, by percent, individually).
 * Coins and items go into the inventory ledger (one entry per holder, one
 * distribution id); Experience Points into the advancement ledger.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { withRules } from '../../base/withRules';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import EmptyArt from '../../base/EmptyArt';
import Icon from '../../base/Icon';
import { later } from '../../base/Later';
import NumberField from '../../base/NumberField';
import NumberStepper from '../../base/NumberStepper';
import SearchField from '../../base/SearchField';
import SegmentedControl from '../../base/SegmentedControl';
import SelectField from '../../base/SelectField';
import TextField from '../../base/TextField';
import Checkbox from '../../base/Checkbox';
import Wizard from '../../base/wizard/Wizard';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import type { WizardStep } from '../../base/wizard/types';
import IdentityGate from '../../identity/IdentityGate';
import RecipientPicker from '../shared/RecipientPicker';
import CoinIcon from '../currency/CoinIcon';
import { coinAbbr, coinName, currencyName, formatPurse } from '../currency/labels';
import { usePartyData } from '../workspace/usePartyData';
import { ShareControls, itemsText, shareModeOf, signedPurse, type Recipient, type ShareChoice } from './shared';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/base';
import '../../../i18n/parts/identity';
import '../../../i18n/parts/items';
import '../../../i18n/parts/npcs';
import '../../../i18n/parts/players';
import '../../../i18n/parts/trades';
import type { TranslationDictionary } from '../../../i18n/en';
import type { Identity } from '../../../lib/crypto/identity';
import { itemShares } from '../../../lib/campaign/shareHoldings';
import { OPEN_INVITES_EVENT } from '../../../lib/ui/campaignEvents';
import { uuidV7 } from '../../../lib/crypto/campaignContent';
import { ensureCampaignKeys, type CampaignKeys } from '../../../lib/campaign/keys';
import { ADVANCEMENT_LIMITS, standingOf } from '../../../lib/campaign/advancements';
import { loadLedger, type OpenLedger } from '../../../lib/campaign/advancementStore';
import { LevelUnknownError } from '../../../lib/campaign/trustedEntries';
import { INVENTORY_LIMITS, applyInventoryChanges, itemKey, mayCreateFreeText, negateLine, textDetails, type HeldItem, type Holdings, type InventoryChange, type ItemChange, type TextDetails, type TransferLine } from '../../../lib/campaign/inventory';
import {
  entryHolder,
  fetchInventory,
  holdingsOf,
  openInventory,
  lacksChestKeys,
  partyHolder,
  recordInventoryChanges,
  recordPartyTransfer,
  sendOnTop,
  storageCovers,
  InventoryError,
  isTooLarge,
  lockedChest,
  type ChangeDraft,
  type OpenedEntry,
} from '../../../lib/campaign/inventoryStore';
import type { InventoryResponse } from '../../../lib/campaign/inventoryWire';
import { prepareAward, settleAward, storeAward } from '../../../lib/campaign/distributionAward';
import { sendingOf, type Sending } from '../../../lib/campaign/distributionSending';
import { isLootDistributed, recordFightLoot, sendingOf as lootSendingOf, type Sending as LootSending } from '../../../lib/campaign/distributionLoot';
import { needsConsent, rereadUnread, unreadIds, unreadOf, type UnreadHolders } from '../../../lib/campaign/distributionUnread';
import { CURRENCY_LIMITS, STANDARD_CURRENCY, activeCoins, addPurses, coinKey, currencyOf, largestCoins, splitCoinKey, takeFromPurse, type CurrencyBook, type Purse } from '../../../lib/campaign/currency';
import { loadCurrencyBook } from '../../../lib/campaign/currencyStore';
import { percentsValid, shareAmount, shareCoins, shareItem, type ItemMode } from '../../../lib/campaign/distribution';
import type { StartingEquipment } from '../../../lib/campaign/startingEquipment';
import { fetchRoster, type Roster } from '../../../lib/campaign/roster';
import { membersOf } from '../../../lib/campaign/parties';
import { openCharacterCards, type CardSummary } from '../../../lib/campaign/characterCards';
import type { CampaignCharacterRules } from '../../../lib/campaign/rules';
import type { CampaignCharacterRecord } from '../../../lib/characters/wire';
import type { CampaignPlayer } from '../../../lib/characters/server';
import { loadCampaignContext } from '../../../lib/characters/campaignContext';
import { characterContentSources, commonerContentSources } from '../../../lib/campaignContent/characterContent';
import { createRulesContent, type ContentSource, type RulesContent } from '../../../lib/rules/srd521/content';
import { xpForLevel } from '../../../lib/rules/srd521/advancement';
import { npcEquipment } from '../../../lib/npcs/carry';
import { fetchNpcs, openNpcSection } from '../../../lib/npcs/client';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import { codeFile } from '../../../lib/ui/codeFile';
import { focusTarget } from '../../../lib/ui/focusTarget';
import { formatMessage } from '../../../lib/ui/format';
import { queueToast } from '../../../lib/ui/toast';
import { createEntryNames } from '../../character/entryNames';
import { activeStages, stageName, type ConditionSettings, type ConditionStage } from '../../../lib/items/conditions';
import { loadConditionSettings } from '../../../lib/items/conditionStore';
import { defaultConditionOf } from '../../../lib/items/carried';
import { lootCondition, matchGear, mergeLoot } from '../../../lib/items/loot';
import { sourceToBook, type LootPrefill } from '../../../lib/items/lootPrefill';
import type { NpcHoldings } from '../../../lib/items/npcLoot';
import { takeLootPrefill } from '../../../lib/items/lootPrefillRead';
import { trinketOf } from '../../../lib/encounters/trinkets';
import { localize } from '../../../lib/srd/content';
import { useChestGap } from './useChestGap';
import '../../../styles/campaign.css';

// Bars, stacks and pictures come after the first step
const XpShares = later(() => import('./XpShares'), { ahead: true, spinner: true });
const CoinShares = later(() => import('./CoinShares'), { ahead: true, spinner: true });
const ItemShares = later(() => import('./ItemShares'), { ahead: true, spinner: true });
const ItemPicture = later(() => import('./ItemPicture'), { ahead: true });

export interface DistributionWizardProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  rules: CampaignCharacterRules;
  sources: ContentSource[];
  members: CampaignPlayer[];
  records: CampaignCharacterRecord[];
  isDm: boolean;
  /** Leader mode: hand out from this party's storage */
  leaderPartyId: string | null;
  /** Player management, where the wizard returns to */
  backHref: string;
  /** DM roles: NPC chosen in advance (from the NPC page) */
  preselectNpc?: string | null;
}

interface ItemRow {
  key: string;
  label: string;
  ref?: string;
  name?: string;
  /** Description and picture of a text item from the storage */
  details?: TextDetails;
  /** Stage of the item condition (phase L), for catalog items while conditions are on */
  condition?: string;
  quantity: number | null;
  mode: ItemMode;
  individual: Record<string, number | null>;
}

interface DistributionData {
  direction: 'give' | 'take';
  characters: string[];
  /** DM roles: NPCs as holders (coins and items, no Experience Points) */
  npcs: string[];
  storages: string[];
  xp: number | null;
  xpShare: ShareChoice;
  xpPercents: Record<string, number | null>;
  xpIndividual: Record<string, number | null>;
  currencyId: string;
  coins: Record<string, number | null>;
  coinShare: ShareChoice;
  coinPercents: Record<string, number | null>;
  coinIndividual: Record<string, Record<string, number | null>>;
  items: ItemRow[];
  /** Where the papers of a plundered shop go, by their id on the shelf */
  papers: Record<string, string>;
  reason: string;
}

const INITIAL: DistributionData = {
  direction: 'give',
  characters: [],
  npcs: [],
  storages: [],
  xp: null,
  xpShare: { mode: 'each', split: 'equal' },
  xpPercents: {},
  xpIndividual: {},
  currencyId: STANDARD_CURRENCY,
  coins: {},
  coinShare: { mode: 'each', split: 'equal' },
  coinPercents: {},
  coinIndividual: {},
  items: [],
  papers: {},
  reason: '',
};

/** Coins by coin key; those the campaign no longer uses are left out */
const rewardCoins = (coins: Readonly<Record<string, number>>, book: CurrencyBook): Purse =>
  Object.fromEntries(
    Object.entries(coins).flatMap(([id, amount]) => {
      const key = splitCoinKey(id) ? id : coinKey(STANDARD_CURRENCY, id);
      const parts = splitCoinKey(key);
      const currency = parts ? currencyOf(book, parts.currencyId) : null;
      return currency?.coins.some((coin) => coin.id === parts?.coinId && !coin.archived) ? [[key, amount]] : [];
    }),
  );

/** One row for the same text item of several NPCs */
function mergeRows(rows: readonly ItemRow[]): ItemRow[] {
  const merged = new Map<string, ItemRow>();
  for (const row of rows) {
    const same = merged.get(row.key);
    merged.set(row.key, same ? { ...same, quantity: (same.quantity ?? 0) + (row.quantity ?? 0) } : row);
  }
  return [...merged.values()];
}

/** The wizard after an encounter: its characters, the XP and the gear of the defeated opponents (phase L4) */
function lootData(loot: LootPrefill, context: WizardContext, held: readonly NpcHoldings[], xpUsed: boolean, lang: string): DistributionData {
  const characters = loot.characters.filter((id) => context.names.has(id));
  const armor = new Set(context.itemOptions.filter((option) => option.armor).map((option) => option.ref));
  const random = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
  const found = loot.gear.flatMap((line) =>
    matchGear(line, context.itemOptions).flatMap((item) =>
      // Each piece gets its own condition; armor of the defeated is worn harder
      Array.from({ length: item.quantity }, () => {
        const stage = lootCondition(context.stages, random, armor.has(item.ref));
        return { ref: item.ref, quantity: 1, ...(stage ? { condition: stage.id } : {}) };
      }),
    ),
  );
  // Exact items (quest rewards) keep the condition the DM chose
  const known = new Set(context.itemOptions.map((option) => option.ref));
  const exact = (loot.items ?? []).filter((item) => known.has(item.ref) && (!item.condition || context.stages.some((stage) => stage.id === item.condition)));
  // Trinkets of the fight become named items (phase E6)
  const trinkets: ItemRow[] = (loot.trinkets ?? []).flatMap((n) => {
    const trinket = trinketOf(n);
    if (!trinket) return [];
    const name = localize(trinket.name, lang).slice(0, INVENTORY_LIMITS.name);
    return [{ key: `name:${name.toLocaleLowerCase(lang)}`, label: name, name, quantity: 1, mode: 'equal' as const, individual: {} }];
  });
  // What defeated NPCs hold, except what the DM entered already
  const planned = { items: loot.npcs?.planned.items ?? [], coins: rewardCoins(loot.npcs?.planned.coins ?? {}, context.book) };
  const carried = context.npcLoot?.addedByNpcs(held, planned) ?? { items: [], coins: {} };
  const things = carried.items.flatMap((item): ItemRow[] =>
    'name' in item
      ? [{ key: itemKey({ ...item, condition: undefined }), label: item.name, name: item.name, details: textDetails(item), quantity: item.quantity, mode: 'equal', individual: {} }]
      : [],
  );
  const named = mergeRows([...trinkets, ...things]);
  const items: ItemRow[] = mergeLoot([...found, ...exact, ...carried.items.flatMap((item) => ('ref' in item && known.has(item.ref) ? [item] : []))])
    .slice(0, Math.max(0, INVENTORY_LIMITS.items - named.length))
    .map((item): ItemRow => ({
      key: `ref:${item.ref}|${item.condition ?? ''}`,
      label: context.labelOf(item),
      ref: item.ref,
      ...(item.condition ? { condition: item.condition } : {}),
      quantity: item.quantity,
      // Loot is shared out, unless a quest pays every character in full
      mode: loot.share === 'each' ? ('each' as const) : ('equal' as const),
      individual: {},
    }))
    .concat(named);
  // Reward coins name coin keys; older tabs sent standard coin ids
  const coins = addPurses(rewardCoins(loot.coins ?? {}, context.book), rewardCoins(carried.coins, context.book));
  const share: ShareChoice = loot.share === 'each' ? { mode: 'each', split: 'equal' } : { mode: 'split', split: 'equal' };
  return {
    ...INITIAL,
    characters,
    xp: xpUsed && loot.xp > 0 ? loot.xp : null,
    xpShare: share,
    coins,
    // The coin step opens on a currency the reward pays in
    currencyId: splitCoinKey(Object.keys(coins)[0] ?? '')?.currencyId ?? INITIAL.currencyId,
    coinShare: share,
    items,
    reason: loot.title.slice(0, INVENTORY_LIMITS.reason),
  };
}

/** An answer about storages on top of what is known: their numbers belong to the entries that came with them */
const withStorages = (known: InventoryResponse, response: InventoryResponse): InventoryResponse => ({
  ...known,
  owners: { ...known.owners, ...response.owners },
  members: { ...known.members, ...response.members },
  storageChanges: { ...known.storageChanges, ...response.storageChanges },
});

// Only a plundered shop has papers
const CancelDialog = later(() => import('./CancelDialog'));
const PlunderPapers = later(() => import('./PlunderPapers'), { spinner: true });
/** As in PlunderPapers.tsx, which is loaded late */
const STAYS = 'stay';
const partyTarget = (partyId: string) => `p:${partyId}`;

const LEDGER_TABLES = ['campaign_inventory_entries', 'campaign_keys'] as const;

/** Everything the steps need, loaded once; the ledger again while some of it doesn't open */
interface WizardContext {
  /** Leader mode: keys of older entries are still on their way, so the storage isn't known */
  waiting: boolean;
  /** Leader mode: keys went missing after the steps opened; they stay, with what was typed, and wait */
  lacking?: boolean;
  keys: CampaignKeys;
  book: CurrencyBook;
  roster: Roster;
  names: Map<string, string>;
  /** Level on each character's card (start XP before its first ledger entry) */
  levels: Map<string, number>;
  /** Cards of the characters: level and picture */
  cards: ReadonlyMap<string, CardSummary>;
  /** Pictures of characters and NPCs */
  faces: ReadonlyMap<string, Pick<CardSummary, 'portrait' | 'art'>>;
  content: RulesContent;
  itemOptions: { ref: string; label: string; armor: boolean }[];
  /** Item name, with its condition while conditions are on */
  labelOf: (item: HeldItem | ItemChange) => string;
  /** Stages of the item conditions in force; empty while they are off */
  stages: readonly ConditionStage[];
  /** Stage of items without one; null while conditions are off */
  defaultCondition: string | null;
  conditions: ConditionSettings | null;
  response: InventoryResponse;
  entries: OpenedEntry[];
  /** Holders some entries of which don't open */
  unread: UnreadHolders;
  /** DM roles: starting equipment of each character and of NPCs with class levels */
  equipment: Map<string, StartingEquipment>;
  /** DM roles in XP campaigns */
  ledger: OpenLedger | null;
  /** DM roles: the campaign's NPCs with their card names */
  npcs: { id: string; name: string; role: string }[];
  /** What defeated NPCs leave; only the loot of a fight needs it */
  npcLoot: typeof import('../../../lib/items/npcLoot') | null;
  /** Neither a character nor an NPC to give anything to */
  nobody: boolean;
}

/** The page was opened with loot to share out */
const hasLoot = () => typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('loot');

const MATCHES_SHOWN = 8;
/** So many pieces of a row */
const changeOf = (row: ItemRow, quantity: number): ItemChange =>
  row.ref ? { ref: row.ref, quantity, ...(row.condition ? { condition: row.condition } : {}) } : { name: row.name ?? row.label, quantity, ...row.details };
const positive = (purse: Record<string, number | null>): Purse =>
  Object.fromEntries(Object.entries(purse).filter((entry): entry is [string, number] => typeof entry[1] === 'number' && entry[1] > 0));
const negate = (purse: Purse): Purse => Object.fromEntries(Object.entries(purse).map(([key, count]) => [key, -count]));

function DistributionWizard(props: DistributionWizardProps) {
  const dictionary = getTranslations(props.lang);
  return (
    <IdentityGate userId={props.userId} labels={dictionary.identity}>
      {(identity) => <Loader {...props} identity={identity} dictionary={dictionary} />}
    </IdentityGate>
  );
}

type Inner = DistributionWizardProps & { identity: Identity; dictionary: TranslationDictionary };

function Loader(props: Inner) {
  const { campaignId, identity, dictionary, lang, isDm, leaderPartyId } = props;
  const t = dictionary.distribution;
  const parties = usePartyData(campaignId, identity, lang);
  const [context, setContext] = useState<WizardContext | null>(null);
  const [failed, setFailed] = useState(false);
  const [chestRun, setChestRun] = useState(0);
  useChestGap(campaignId, leaderPartyId, identity.userId, context?.waiting === true, () => setChestRun((count) => count + 1));
  const lacks = (response: InventoryResponse) => leaderPartyId !== null && response.storageChanges?.[leaderPartyId] === undefined;

  useEffect(() => {
    let active = true;
    (async (): Promise<WizardContext> => {
      const keys = await ensureCampaignKeys(campaignId, identity);
      const [{ book }, roster, cards, campaign, conditions] = await Promise.all([
        loadCurrencyBook(campaignId, keys, identity),
        fetchRoster(campaignId),
        openCharacterCards(campaignId, props.records, identity),
        loadCampaignContext(campaignId, keys, identity),
        loadConditionSettings(campaignId, keys, identity)
          .then((loaded) => loaded.settings)
          .catch(() => null),
      ]);
      const stages = activeStages(conditions);
      const defaultCondition = defaultConditionOf(conditions);
      const content = createRulesContent(
        characterContentSources(props.sources, campaign.library.ruleset.manifest, campaign.library.entries, campaign.revisions, { characterId: null, partyIds: [] }),
      );
      const labels = createEntryNames(dictionary, lang, content);
      const itemOptions = content
        .list('item')
        .map((entry) => ({ ref: entry.ref, label: labels.entry('item', entry.ref), armor: Boolean(entry.data.armor) }))
        .sort((a, b) => a.label.localeCompare(b.label, lang));
      const labelOf = (item: HeldItem | ItemChange) => {
        if (!('ref' in item)) return item.name;
        const stage = item.condition ? stages.find((entry) => entry.id === item.condition) : undefined;
        return stage ? `${labels.entry('item', item.ref)} (${stageName(stage, dictionary.itemConditions.stages)})` : labels.entry('item', item.ref);
      };
      const names = new Map([...cards].map(([id, card]) => [id, card.name]));
      const levels = new Map([...cards].map(([id, card]) => [id, card.level]));
      const faces = new Map<string, Pick<CardSummary, 'portrait' | 'art'>>(cards);

      if (isDm) {
        const npcLoot = hasLoot() ? codeFile(() => import('../../../lib/items/npcLoot')) : null;
        npcLoot?.catch(() => undefined);
        const partyIds = roster.settings.map((entry) => entry.partyId);
        const npcList = await fetchNpcs(campaignId);
        const npcs = (
          await Promise.all(
            npcList.records.map(async (record) => {
              const card = await openNpcSection(record, 'card', npcList, keys, identity);
              if (card.ok) faces.set(record.id, card.value);
              return card.ok ? { id: record.id, name: card.value.name, role: card.value.classLabel } : null;
            }),
          )
        )
          .filter((npc): npc is { id: string; name: string; role: string } => npc !== null)
          .sort((a, b) => a.name.localeCompare(b.name, lang));
        for (const npc of npcs) names.set(npc.id, npc.name);
        const npcContent = () => createRulesContent(commonerContentSources(props.sources, campaign.library.ruleset.manifest, campaign.library.entries, campaign.revisions));
        const [response, equipment, npcBases, ledger] = await Promise.all([
          fetchInventory(
            campaignId,
            [...props.records.map((record) => record.id), ...npcs.map((npc) => npc.id)],
            [...new Set(partyIds)],
          ),
          // Works out whole sheets, which party leaders never need
          codeFile(() => import('../../../lib/campaign/startingEquipment')).then((file) => file.loadStartingEquipment(campaignId, props.records, keys, identity, props.sources)),
          npcEquipment(npcList, keys, identity, npcContent),
          props.rules.advancement === 'xp' ? loadLedger(campaignId, keys, identity) : Promise.resolve(null),
        ]);
        const opened = await openInventory(campaignId, response, { kind: 'dm', keys });
        return { keys, book, roster, names, levels, cards, faces, content, itemOptions, labelOf, stages, defaultCondition, conditions, response, entries: opened.entries, unread: unreadOf(opened), equipment: new Map([...equipment, ...npcBases]), ledger, npcs, npcLoot: await npcLoot, nobody: props.records.length === 0 && npcList.records.length === 0, waiting: false };
      }
      if (!leaderPartyId) throw new InventoryError(403, 'not-allowed');
      // NPC members the leader knows (revealed or assigned to them) receive like characters
      const waiting = await lacksChestKeys(campaignId, leaderPartyId, identity.userId);
      const [response, npcList] = await Promise.all([fetchInventory(campaignId, [], [leaderPartyId]), fetchNpcs(campaignId)]);
      const npcs = (
        await Promise.all(
          npcList.records.map(async (record) => {
            const card = await openNpcSection(record, 'card', npcList, keys, identity).catch(() => null);
            if (card?.ok) faces.set(record.id, card.value);
            return card?.ok ? { id: record.id, name: card.value.name, role: card.value.classLabel } : null;
          }),
        )
      ).filter((npc): npc is { id: string; name: string; role: string } => npc !== null);
      for (const npc of npcs) names.set(npc.id, npc.name);
      const opened = await openInventory(campaignId, response, { kind: 'owner', identity });
      return { keys, book, roster, names, levels, cards, faces, content, itemOptions, labelOf, stages, defaultCondition, conditions, response, entries: opened.entries, unread: unreadOf(opened), equipment: new Map(), ledger: null, npcs, npcLoot: null, nobody: false, waiting: waiting || response.storageChanges?.[leaderPartyId] === undefined };
    })()
      .then((loaded) => active && setContext(loaded))
      .catch((err) => {
        console.error('[distribution] Loading failed:', err);
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [campaignId, identity, isDm, leaderPartyId, props.records, props.sources, props.rules.advancement, dictionary, lang, chestRun]);

  // Party storages need the members to wrap for; load them once the parties are known
  const [storageResponse, setStorageResponse] = useState<InventoryResponse | null>(null);
  useEffect(() => {
    if (!isDm || !parties.ready || !context) return;
    const ids = parties.parties.map((party) => party.id);
    if (ids.length === 0) return;
    let active = true;
    fetchInventory(campaignId, [], ids)
      .then(async (response) => {
        if (!active) return;
        const opened = await openInventory(campaignId, response, { kind: 'dm', keys: context.keys });
        if (active) {
          setStorageResponse(response);
          setContext((current) =>
            current
              ? {
                  ...current,
                  response: { ...current.response, members: { ...current.response.members, ...response.members }, storageChanges: response.storageChanges },
                  entries: [...current.entries.filter(({ entry }) => !entry.partyId), ...opened.entries],
                  unread: rereadUnread(current.unread, (holder) => holder.startsWith('party:'), unreadOf(opened)),
                }
              : current,
          );
        }
      })
      .catch((err) => console.warn('[distribution] Loading party storages failed:', err));
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the context is set once; reloading storages on every change would loop
  }, [isDm, parties.ready, parties.parties, campaignId, context?.keys]);

  // Inventories read again while saving: the steps go on with them, and ask about entries that don't open
  const onReread: OnReread = (holders, response, entries, unread) =>
    setContext(
      (current) =>
        current && {
          ...current,
          response: withStorages(current.response, response),
          lacking: lacks(response),
          entries: [...current.entries.filter(({ entry }) => !holders.includes(entryHolder(entry))), ...entries],
          unread: rereadUnread(current.unread, (holder) => holders.includes(holder), unread),
        },
    );

  // While entries don't open, the ledger is read again as soon as somebody wrapped them; what was typed stays
  const [run, setRun] = useState(0);
  const readAgain = () => setRun((count) => count + 1);
  useChestGap(campaignId, leaderPartyId, identity.userId, context?.lacking === true, readAgain);
  useRealtime(campaignId, LEDGER_TABLES, readAgain, { enabled: !!context && context.unread.size > 0, throttleMs: 1500 });
  useEffect(() => {
    if (run === 0 || !context) return;
    let active = true;
    (async () => {
      const keys = await ensureCampaignKeys(campaignId, identity);
      const response = await (isDm
        ? fetchInventory(campaignId, [...props.records.map((record) => record.id), ...context.npcs.map((npc) => npc.id)], parties.parties.map((party) => party.id))
        : fetchInventory(campaignId, [], leaderPartyId ? [leaderPartyId] : []));
      const opened = await openInventory(campaignId, response, isDm ? { kind: 'dm', keys } : { kind: 'owner', identity });
      if (active) setContext((current) => current && { ...current, response: withStorages(current.response, response), lacking: lacks(response), entries: opened.entries, unread: unreadOf(opened) });
    })().catch((err) => console.error('[distribution] Reading the ledger again failed:', err));
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a signal reads again; the context it changes would loop
  }, [run]);

  if (!isDm && !leaderPartyId) return <Alert tone="warning">{t.notAllowed}</Alert>;
  if (failed && !context) return <Alert tone="danger">{t.loadFailed}</Alert>;
  if (!context || !parties.ready || (isDm && parties.parties.length > 0 && !storageResponse)) {
    return (
      <p className="flex items-center gap-2 text-sm text-fg-muted">
        <Icon name="loader" className="animate-spin text-accent" />
        {t.loading}
      </p>
    );
  }
  if (context.nobody) {
    return (
      <EmptyArt
        size="stage"
        art="empty-characters"
        title={t.emptyPage.title}
        action={
          <>
            <Button variant="primary" icon="user-plus" onClick={() => window.dispatchEvent(new CustomEvent(OPEN_INVITES_EVENT))}>
              {t.emptyPage.invite}
            </Button>
            <a className="realm-btn realm-btn--secondary realm-btn--md" href={`${props.backHref}?tab=npcs&new=1`}>
              <Icon name="plus" />
              {t.emptyPage.createNpc}
            </a>
          </>
        }
      >
        {t.emptyPage.text}
      </EmptyArt>
    );
  }
  if (context.waiting) {
    return (
      <Alert tone="warning">
        <p>{dictionary.partyStorage.gap.waitingLeader}</p>
      </Alert>
    );
  }
  return <DistributionFlow {...props} context={context} parties={parties} onReread={onReread} />;
}

interface Plan {
  recipients: Recipient[];
  characterRecipients: Recipient[];
  xp: Record<string, number>;
  xpRemainder: number;
  coins: Record<string, Purse>;
  coinRemainder: Record<string, number>;
  items: Record<string, ItemChange[]>;
  itemRemainders: string[];
  /** Names of holders who can't pay what is taken */
  short: string[];
  /** Who holds fewer items than would be taken */
  itemsShort: string[];
  /** Leader mode: what the storage lacks */
  storageShort: string[];
}

type OnReread = (holders: readonly string[], response: InventoryResponse, entries: OpenedEntry[], unread: UnreadHolders) => void;

function DistributionFlow(props: Inner & { context: WizardContext; parties: ReturnType<typeof usePartyData>; onReread: OnReread }) {
  const { campaignId, identity, dictionary, lang, isDm, leaderPartyId, context, parties, rules } = props;
  const t = dictionary.distribution;
  const c = dictionary.currencies;
  const { book, roster } = context;
  // The loot of an encounter, taken once
  const [loot] = useState<LootPrefill | null>(() =>
    !(props.preselectNpc && context.npcs.some((npc) => npc.id === props.preselectNpc)) && isDm && hasLoot() ? takeLootPrefill(campaignId) : null,
  );
  const npcHoldings = (npcId: string, entries: readonly OpenedEntry[]) => holdingsOf(entries, npcId, book, context.equipment.get(npcId), context.conditions);
  /** What the defeated NPCs hold as the page opens; the steps start with it */
  const [spoils] = useState<NpcHoldings[]>(() =>
    (loot?.npcs?.ids ?? [])
      .filter((id) => context.npcs.some((npc) => npc.id === id))
      .map((npcId) => ({ npcId, ...npcHoldings(npcId, context.entries) })),
  );
  const carriers = spoils.filter((npc) => npc.items.length > 0 || Object.keys(npc.coins).length > 0);
  const [start] = useState<DistributionData>(() => {
    if (props.preselectNpc && context.npcs.some((npc) => npc.id === props.preselectNpc)) return { ...INITIAL, npcs: [props.preselectNpc] };
    return loot ? lootData(loot, context, spoils, isDm && rules.advancement === 'xp', lang) : INITIAL;
  });
  const [data, setData] = useState(start);
  const [submitting, setSubmitting] = useState(false);
  /** Coins and items on their way, and whether they are stored: a second try then only adds what is missing */
  const sending = useRef<LootSending | null>(null);
  const stored = useRef(false);
  const [notice, setNotice] = useState<{ tone: 'danger' | 'warning'; message: string } | null>(null);
  const lackingText = context.lacking ? dictionary.partyStorage.gap.waitingLeader : null;
  const lackingNotice = useMemo(() => (lackingText ? { tone: 'warning' as const, message: lackingText } : null), [lackingText]);
  /** Entries that don't open and the member goes on without; one that turns up later asks again */
  const [accepted, setAccepted] = useState<readonly string[]>([]);
  const [search, setSearch] = useState('');
  const [freeText, setFreeText] = useState('');
  const update = (patch: Partial<DistributionData>) => {
    setNotice(null);
    setData((current) => ({ ...current, ...patch }));
  };

  const inactive = useMemo(
    () => new Set([...roster.inactiveCharacters, ...roster.settings.filter((entry) => entry.inactiveSince).map((entry) => entry.partyId)]),
    [roster],
  );
  const leaderParty = leaderPartyId ? parties.parties.find((party) => party.id === leaderPartyId) : undefined;
  const partyName = (id: string) => {
    const party = parties.parties.find((entry) => entry.id === id);
    return party ? parties.nameOf(party.name) : '';
  };
  const storageName = (id: string) => formatMessage(t.storageOf, { party: partyName(id) });
  const nameOf = (id: string) => context.names.get(id) ?? dictionary.roster.unknownCharacter;
  /** A sheet that can't be read hides its name too, so its player says whose it is */
  const withPlayer = ({ id, owner }: CampaignCharacterRecord) => [nameOf(id), props.members.find((member) => member.id === owner.id)?.name].filter(Boolean).join(' · ');

  // Leader mode: members of the party only, from its storage, give only
  const leaderMembers = leaderPartyId ? [...membersOf(leaderPartyId, parties.memberships)] : [];
  const pickable = props.records
    .filter((record) => (leaderPartyId ? leaderMembers.includes(record.id) : true))
    .filter((record) => record.status === 'complete')
    .map((record) => ({ id: record.id, name: nameOf(record.id), detail: props.members.find((member) => member.id === record.owner.id)?.name }))
    // Leader mode: NPC members receive like characters (their reader holds the key)
    .concat(
      leaderPartyId
        ? context.npcs.filter((npc) => leaderMembers.includes(npc.id) && context.response.owners[npc.id]?.publicKeys).map((npc) => ({ id: npc.id, name: npc.name, detail: dictionary.npcs.npcLabel }))
        : [],
    );
  const storageHeld: Holdings | null = leaderPartyId ? holdingsOf(context.entries, partyHolder(leaderPartyId), book, undefined, context.conditions) : null;
  // Loot is only handed out; the Dungeon Master takes things away in a distribution of its own
  const direction = leaderPartyId || loot ? 'give' : data.direction;
  const sign = direction === 'give' ? 1 : -1;

  const hasMembers = (partyId: string) => membersOf(partyId, parties.memberships).size > 0;
  const characters = data.characters.filter((id) => !inactive.has(id) && pickable.some((entry) => entry.id === id));
  const storages = leaderPartyId ? [] : data.storages.filter((id) => !inactive.has(id) && hasMembers(id));
  const npcs = leaderPartyId ? [] : data.npcs.filter((id) => context.npcs.some((npc) => npc.id === id));
  const characterRecipients: Recipient[] = characters.map((id) => ({ key: id, name: nameOf(id) }));
  const recipients: Recipient[] = [...characterRecipients, ...npcs.map((id) => ({ key: id, name: nameOf(id) })), ...storages.map((id) => ({ key: partyHolder(id), name: storageName(id) }))];
  const currency = currencyOf(book, data.currencyId) ?? book.currencies[0];
  const xpUsed = isDm && rules.advancement === 'xp';

  // Papers of a plundered shop: each goes to one place, on its own when a single chest was chosen
  const plundered = loot?.booking?.kind === 'shop' ? loot.booking : null;
  const paperIds = plundered?.papers ?? [];
  const paperTo = Object.fromEntries(paperIds.map((id) => [id, data.papers[id] ?? (storages.length === 1 ? partyTarget(storages[0]) : '')]));
  const leaving = Object.entries(paperTo).flatMap(([id, to]) => (to && to !== STAYS ? [{ id, to }] : []));
  /** Gets a paper and nothing else: the line of the paper says it, a card with "no change" would deny it */
  const onlyPaper = (key: string) =>
    leaving.some(({ to }) => to === `c:${key}` || storages.some((id) => partyHolder(id) === key && partyTarget(id) === to)) &&
    !plan.xp[key] && !plan.items[key]?.length && Object.keys(plan.coins[key] ?? {}).length === 0;
  const chosenFirst = (ids: readonly string[], picked: readonly string[]) => [...ids.filter((id) => picked.includes(id)), ...ids.filter((id) => !picked.includes(id))];
  const papers = (choosing: boolean) =>
    plundered && paperIds.length > 0 ? (
      <PlunderPapers
        campaignId={campaignId}
        identity={identity}
        shopId={plundered.shopId}
        paperIds={paperIds}
        targets={[
          ...chosenFirst(parties.parties.filter((party) => !inactive.has(party.id) && hasMembers(party.id)).map((party) => party.id), storages).map((id) => ({ value: partyTarget(id), label: storageName(id) })),
          ...chosenFirst(pickable.filter((entry) => !inactive.has(entry.id)).map((entry) => entry.id), characters).map((id) => ({ value: `c:${id}`, label: nameOf(id) })),
        ]}
        chosen={paperTo}
        onChoose={choosing ? (next) => setData((current) => ({ ...current, papers: { ...current.papers, ...next } })) : null}
        dictionary={dictionary}
      />
    ) : null;

  // Holders whose holdings aren't complete here: their numbers would be wrong, and taking from them waits
  const givers = leaderPartyId ? [{ key: partyHolder(leaderPartyId), name: storageName(leaderPartyId) }] : direction === 'take' ? recipients : spoils.map(({ npcId }) => ({ key: npcId, name: nameOf(npcId) }));
  const unread = [...recipients, ...givers.filter((giver) => !recipients.some((recipient) => recipient.key === giver.key))].filter((holder) => context.unread.has(holder.key));
  const uncertain = givers.filter((giver) => context.unread.has(giver.key));
  const locked = needsConsent(context.unread, uncertain.map((giver) => giver.key), accepted);
  // Only DM roles go on without what doesn't open; a leader waits, or leaves it to them where it never opens
  const leftToDm = !isDm && uncertain.some((giver) => context.unread.get(giver.key)?.state === 'damaged');
  const lockedText = leftToDm ? t.unread.damagedLeader : leaderPartyId ? t.unread.lockedLeader : t.unread.locked;
  const accept = (on: boolean) => {
    setNotice(null);
    setAccepted(on ? unreadIds(context.unread, uncertain.map((giver) => giver.key)) : []);
  };

  /** What a holder holds now; null when the reader can't know (leader mode, characters) */
  const before = (key: string): Holdings | null => {
    if (key.startsWith('party:')) return holdingsOf(context.entries, key, book, undefined, context.conditions);
    if (!isDm) return null;
    return holdingsOf(context.entries, key, book, context.equipment.get(key) ?? { items: [], coins: 0 }, context.conditions);
  };

  const plan: Plan = useMemo(() => {
    const keys = recipients.map((recipient) => recipient.key);
    const xp = shareAmount(data.xp ?? 0, characters, shareModeOf(data.xpShare), data.xpPercents, data.xpIndividual);
    const individualCoins = Object.fromEntries(Object.entries(data.coinIndividual).map(([key, purse]) => [key, positive(purse)]));
    const coinShares = shareCoins(positive(data.coins), keys, shareModeOf(data.coinShare), book, data.coinPercents, individualCoins);
    const items: Record<string, ItemChange[]> = Object.fromEntries(keys.map((key) => [key, []]));
    const itemRemainders: string[] = [];
    for (const row of data.items) {
      const shares = shareItem(row.quantity ?? 0, keys, row.mode, row.individual);
      for (const key of keys) {
        const quantity = shares.shares[key] ?? 0;
        if (quantity > 0) items[key].push(changeOf(row, quantity * sign));
      }
      if (shares.remainder > 0) itemRemainders.push(`${shares.remainder} ${row.label}`);
    }
    const coins: Record<string, Purse> = {};
    const short: string[] = [];
    for (const recipient of recipients) {
      const share = coinShares.shares[recipient.key] ?? {};
      if (Object.keys(share).length === 0) continue;
      if (direction === 'give') {
        coins[recipient.key] = share;
        continue;
      }
      const held = before(recipient.key);
      const taken = held ? takeFromPurse(held.coins, share, book) : null;
      if (taken) coins[recipient.key] = taken;
      else short.push(recipient.name);
    }
    // Holdings with entries that don't open may hold more than shows here
    const itemsShort = recipients.filter(({ key }) => !context.unread.has(key) && itemShares(before(key), items[key], context.defaultCondition).some((share) => share.short)).map(({ name }) => name);
    // Leader: the storage hands out exactly the coins and items it holds
    const storageShort: string[] = [];
    if (storageHeld) {
      const total: Purse = {};
      for (const purse of Object.values(coins)) for (const [key, count] of Object.entries(purse)) total[key] = (total[key] ?? 0) + count;
      for (const [key, count] of Object.entries(total)) {
        if ((storageHeld.coins[key] ?? 0) < count) storageShort.push(formatPurse({ [key]: count - (storageHeld.coins[key] ?? 0) }, book, c, lang));
      }
      for (const row of data.items) {
        const sameLine = (item: HeldItem | ItemChange) =>
          row.ref ? 'ref' in item && item.ref === row.ref && (item.condition ?? null) === (row.condition ?? null) : 'name' in item && itemKey(item) === itemKey({ name: row.name ?? row.label, quantity: 1, ...row.details, ...(item.condition ? { condition: item.condition } : {}) });
        const given = Object.values(items).reduce((sum, list) => sum + list.filter(sameLine).reduce((part, item) => part + item.quantity, 0), 0);
        const held = storageHeld.items.find(sameLine)?.quantity ?? 0;
        if (given > held) storageShort.push(`${given - held} ${row.label}`);
      }
    }
    return {
      recipients,
      characterRecipients,
      xp: Object.fromEntries(Object.entries(xp.shares).map(([id, amount]) => [id, amount * sign])),
      xpRemainder: xp.remainder,
      coins,
      coinRemainder: coinShares.remainder,
      items,
      itemRemainders,
      short,
      itemsShort,
      storageShort,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `before` reads context, of which only the entries change
  }, [data, book, direction, context.entries, characters.join(), npcs.join(), storages.join()]);

  /** What leaves the inventories of the defeated NPCs with this distribution, and what to say when more is handed out than they still have */
  const npcLoot = (entries: readonly OpenedEntry[]) => {
    const { npcLoot: rules } = context;
    if (direction !== 'give' || spoils.length === 0 || !rules) return { taken: [], gone: '' };
    // What this page sent already doesn't count: an answer may have got lost, and the server takes it only once
    const others = entries.filter(({ entry }) => !entry.distributionId || entry.distributionId !== sending.current?.id);
    const given = { coins: addPurses(...Object.values(plan.coins)), items: Object.values(plan.items).flat() };
    const offered = { coins: positive(start.coins), items: start.items.map((row) => changeOf(row, row.quantity ?? 0)) };
    const left = rules.stillWithNpcs(spoils, spoils.map(({ npcId }) => ({ npcId, ...npcHoldings(npcId, others) })), offered, given, book);
    const textOf = ({ coins, items }: typeof left.missing) => [formatPurse(coins, book, c, lang), items.length > 0 ? itemsText(items, context.labelOf, lang) : ''].filter(Boolean).join(', ');
    const [what, rest] = [textOf(left.missing), textOf(left.left)];
    return { taken: rules.takenFromNpcs(left.held, left.offered, given, book), gone: what && formatMessage(rest ? t.npcsShort : t.npcsGone, { what, left: rest }) };
  };
  const { taken: fromNpcs, gone: goneFromNpcs } = npcLoot(context.entries);

  /** Experience Points a character has now; null when they can't be read */
  const xpStanding = (id: string): number | null => {
    const level = context.levels.get(id);
    if (!context.ledger || (level === undefined && !context.ledger.ledger.characters[id])) return null;
    return standingOf(context.ledger.ledger, id, [], rules, () => xpForLevel(level ?? 1)).xp;
  };

  const remainderText = (remainder: Record<string, number>) =>
    Object.entries(remainder)
      .map(([id, value]) => {
        const entry = currencyOf(book, id);
        return entry ? formatPurse(largestCoins(value, entry), book, c, lang) : '';
      })
      .filter(Boolean)
      .join(', ');
  const remainderLabel = leaderPartyId ? t.previewRemainderLeader : t.previewRemainder;

  // ---------------------------------------------------------------------------
  // Steps
  // ---------------------------------------------------------------------------

  const storageParties = parties.parties.filter((party) => !inactive.has(party.id));

  const stepRecipients: WizardStep<DistributionData> = {
    key: 'recipients',
    label: t.steps.recipients,
    validate: () => (recipients.length === 0 && !plundered?.papersOnly ? t.chooseRecipients : locked ? lockedText : null),
    render: () => (
      <div className="space-y-6">
        <WizardStepHeader title={t.steps.recipients} description={t.recipientsIntro} />
        {loot?.result === 'defeat' && <Alert tone="info">{t.afterDefeat}</Alert>}
        {(loot?.trinkets?.length ?? 0) > 0 && <Alert tone="info">{t.trinketFound}</Alert>}
        {carriers.length > 0 && (
          <Alert tone="info">{formatMessage(t.fromNpcs, { names: new Intl.ListFormat(lang).format(carriers.map(({ npcId }) => nameOf(npcId))) })}</Alert>
        )}
        {!leaderPartyId && !loot && (
          <div className="space-y-2">
            <p className="text-sm font-semibold text-fg">{t.direction}</p>
            <SegmentedControl
              label={t.direction}
              value={data.direction}
              onChange={(next) => update({ direction: next })}
              options={[
                { value: 'give', label: t.give },
                { value: 'take', label: t.take },
              ]}
            />
          </div>
        )}
        <RecipientPicker
          characters={pickable}
          parties={leaderPartyId ? { ...parties, parties: parties.parties.filter((party) => party.id === leaderPartyId) } : parties}
          inactive={inactive}
          selected={data.characters}
          onChange={(next) => update({ characters: next })}
          labels={{ legend: t.recipients, all: t.all, none: t.none, party: t.party, empty: t.noCharacters }}
        />
        {!leaderPartyId && context.npcs.length > 0 && (
          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold text-fg">{t.npcs}</legend>
            <p className="text-2xs text-fg-muted">{t.npcsHint}</p>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {context.npcs.map((npc) => (
                <Checkbox
                  key={npc.id}
                  checked={data.npcs.includes(npc.id)}
                  onChange={(on) => update({ npcs: on ? [...data.npcs, npc.id] : data.npcs.filter((id) => id !== npc.id) })}
                  label={npc.name}
                  description={npc.role || undefined}
                />
              ))}
            </div>
          </fieldset>
        )}
        {!leaderPartyId && (
          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold text-fg">{t.storages}</legend>
            <p className="text-2xs text-fg-muted">{t.storagesHint}</p>
            {storageParties.length === 0 ? (
              <p className="text-sm text-fg-muted">{t.noStorages}</p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {storageParties.map((party) => (
                  <Checkbox
                    key={party.id}
                    checked={storages.includes(party.id)}
                    onChange={(on) => update({ storages: on ? [...data.storages, party.id] : data.storages.filter((id) => id !== party.id) })}
                    label={storageName(party.id)}
                    disabled={!hasMembers(party.id)}
                    description={hasMembers(party.id) ? undefined : t.storageNoMembers}
                  />
                ))}
              </div>
            )}
          </fieldset>
        )}
      </div>
    ),
  };

  const stepXp: WizardStep<DistributionData> = {
    key: 'xp',
    label: t.steps.xp,
    validate: (current) =>
      xpUsed && current.xpShare.mode === 'split' && current.xpShare.split === 'percent' && (current.xp ?? 0) > 0 && !percentsValid(characters, current.xpPercents)
        ? t.percentInvalid
        : null,
    render: () => {
      const mode = shareModeOf(data.xpShare);
      return (
        <div className="space-y-5">
          <WizardStepHeader title={t.steps.xp} description={t.xpIntro} />
          {!xpUsed ? (
            <Alert tone="info">{t.xpMilestones}</Alert>
          ) : characters.length === 0 ? (
            <Alert tone="info">{t.xpNoCharacters}</Alert>
          ) : (
            <>
              <ShareControls
                choice={data.xpShare}
                onChange={(xpShare) => update({ xpShare })}
                recipients={characterRecipients}
                percents={data.xpPercents}
                onPercents={(xpPercents) => update({ xpPercents })}
                percentElsewhere
                t={t}
              />
              {mode !== 'individual' && (
                <NumberField
                  label={mode === 'each' ? t.amountEach : t.amountTotal}
                  value={data.xp}
                  onChange={(xp) => update({ xp })}
                  min={0}
                  max={ADVANCEMENT_LIMITS.xp}
                  optional
                  unit={t.xpShort}
                  className="w-56"
                />
              )}
              <XpShares
                recipients={characterRecipients}
                cards={context.cards}
                standingOf={xpStanding}
                shares={plan.xp}
                mode={mode}
                percents={data.xpPercents}
                onPercents={(xpPercents) => update({ xpPercents })}
                individual={data.xpIndividual}
                onIndividual={(xpIndividual) => update({ xpIndividual })}
                remainder={plan.xpRemainder > 0 ? formatMessage(remainderLabel, { remainder: formatMessage(t.xpAmount, { xp: plan.xpRemainder.toLocaleString(lang) }) }) : null}
                t={t}
                lang={lang}
              />
            </>
          )}
        </div>
      );
    },
  };

  // A leader sees what the chest of the party loses beside what its members get
  const givingChest: Recipient[] = leaderPartyId ? [{ key: partyHolder(leaderPartyId), name: storageName(leaderPartyId) }] : [];
  const chestChange = {
    coins: negate(Object.values(plan.coins).reduce<Purse>((sum, purse) => addPurses(sum, purse), {})),
    items: Object.values(plan.items).flat().map((item) => ({ ...item, quantity: -item.quantity })),
  };
  /** As with whoever loses coins: where they don't reach, the stack stays as it is */
  const chestShort = Object.entries(chestChange.coins).some(([key, count]) => (storageHeld?.coins[key] ?? 0) + count < 0);
  const itemsOf = (key: string, held: Holdings | null, items: readonly ItemChange[]) => ({ items: itemShares(context.unread.has(key) ? null : held, items, context.defaultCondition), known: held !== null && !context.unread.has(key) });

  const coinFields = (values: Record<string, number | null>, onChange: (next: Record<string, number | null>) => void, prefix: string) => (
    <div className="flex flex-wrap items-start gap-3">
      {[...activeCoins(currency)]
        .sort((a, b) => b.value - a.value)
        .map((coin) => {
          const key = coinKey(currency.id, coin.id);
          return (
            <div key={`${prefix}:${key}`} className="flex items-end gap-2">
              <span className="mb-3 text-xl">
                <CoinIcon icon={coin.icon} />
              </span>
              <NumberField
                label={coinAbbr(currency, coin, c)}
                value={values[key] ?? null}
                onChange={(value) => onChange({ ...values, [key]: value })}
                min={0}
                max={CURRENCY_LIMITS.count}
                optional
                hint={coinName(currency, coin, c)}
                className="w-28"
              />
            </div>
          );
        })}
    </div>
  );

  const stepCoins: WizardStep<DistributionData> = {
    key: 'coins',
    label: t.steps.coins,
    validate: (current) =>
      current.coinShare.mode === 'split' && current.coinShare.split === 'percent' && Object.keys(positive(current.coins)).length > 0 && !percentsValid(recipients.map((recipient) => recipient.key), current.coinPercents)
        ? t.percentInvalid
        : plan.short.length > 0
          ? formatMessage(t.notEnough, { characters: plan.short.join(', ') })
          : null,
    render: () => {
      const mode = shareModeOf(data.coinShare);
      return (
        <div className="space-y-5">
          <WizardStepHeader title={t.steps.coins} description={t.coinsIntro} />
          {storageHeld && (
            <p className="text-xs text-fg-secondary">
              {uncertain.length > 0 ? t.unread.held : t.storageItems}: {formatPurse(storageHeld.coins, book, c, lang) || (uncertain.length > 0 ? t.unread.none : dictionary.partyStorage.empty)}
            </p>
          )}
          {book.currencies.length > 1 && (
            <SelectField
              label={t.currency}
              value={currency.id}
              onChange={(next) => update({ currencyId: next, coins: {}, coinIndividual: {} })}
              options={book.currencies.map((entry) => ({ value: entry.id, label: currencyName(entry, c) }))}
              className="w-72"
            />
          )}
          <ShareControls
            choice={data.coinShare}
            onChange={(coinShare) => update({ coinShare })}
            recipients={recipients}
            percents={data.coinPercents}
            onPercents={(coinPercents) => update({ coinPercents })}
            percentElsewhere
            t={t}
          />
          {mode !== 'individual' && (
            <>
              <p className="text-sm font-medium text-fg">{mode === 'each' ? t.amountEach : t.amountTotal}</p>
              {coinFields(data.coins, (coins) => update({ coins }), 'total')}
            </>
          )}
          <CoinShares
            shares={[
              ...givingChest.map((chest) => ({ ...chest, held: storageHeld?.coins ?? null, change: chestShort ? {} : chestChange.coins, short: chestShort })),
              ...recipients.map((recipient) => ({
                ...recipient,
                held: context.unread.has(recipient.key) ? null : (before(recipient.key)?.coins ?? null),
                change: plan.coins[recipient.key] ?? {},
                short: plan.short.includes(recipient.name),
                field:
                  mode === 'percent' ? (
                    <NumberField
                      label={formatMessage(t.xpBar.percentFor, { name: recipient.name })}
                      hideLabel
                      value={data.coinPercents[recipient.key] ?? null}
                      onChange={(value) => update({ coinPercents: { ...data.coinPercents, [recipient.key]: value } })}
                      min={0}
                      max={100}
                      optional
                      unit="%"
                      className="w-28"
                    />
                  ) : mode === 'individual' ? (
                    <fieldset>
                      <legend className="sr-only">{formatMessage(t.coinsFor, { name: recipient.name })}</legend>
                      {coinFields(data.coinIndividual[recipient.key] ?? {}, (next) => update({ coinIndividual: { ...data.coinIndividual, [recipient.key]: next } }), recipient.key)}
                    </fieldset>
                  ) : undefined,
              })),
            ]}
            faces={context.faces}
            currencyId={currency.id}
            book={book}
            remainder={mode !== 'individual' && Object.keys(plan.coinRemainder).length > 0 ? formatMessage(remainderLabel, { remainder: remainderText(plan.coinRemainder) }) : null}
            t={t}
            c={c}
            lang={lang}
          />
          {direction === 'take' && <p className="text-2xs text-fg-muted">{t.takeHint}</p>}
        </div>
      );
    },
  };

  const matches = useMemo(() => {
    const query = search.trim().toLocaleLowerCase(lang);
    if (!query) return [];
    return context.itemOptions.filter((option) => option.label.toLocaleLowerCase(lang).includes(query)).slice(0, MATCHES_SHOWN);
  }, [search, context.itemOptions, lang]);
  const addItem = (row: Omit<ItemRow, 'quantity' | 'mode' | 'individual'>) => {
    if (data.items.some((entry) => entry.key === row.key)) return;
    if (data.items.length >= INVENTORY_LIMITS.items) return;
    update({ items: [...data.items, { ...row, quantity: 1, mode: 'each', individual: {} }] });
  };
  const setItem = (key: string, patch: Partial<ItemRow>) => update({ items: data.items.map((entry) => (entry.key === key ? { ...entry, ...patch } : entry)) });
  const freeTextAllowed = mayCreateFreeText(rules.freeTextItems, isDm);

  const stepItems: WizardStep<DistributionData> = {
    key: 'items',
    label: t.steps.items,
    validate: () => (plan.itemsShort.length > 0 ? formatMessage(t.itemsShort, { characters: plan.itemsShort.join(', ') }) : Object.values(paperTo).some((to) => to === '') ? t.papers.undecided : null),
    render: () => (
      <div className="space-y-5">
        <WizardStepHeader title={t.steps.items} description={t.itemsIntro} />
        {storageHeld ? (
          <div className="space-y-2">
            <p className="text-sm font-semibold text-fg">{uncertain.length > 0 ? t.unread.held : t.storageItems}</p>
            {storageHeld.items.length === 0 ? (
              <p className="text-xs text-fg-muted">{uncertain.length > 0 ? t.unread.none : t.storageEmpty}</p>
            ) : (
              <ul className="flex flex-wrap gap-2">
                {storageHeld.items.map((item) => {
                  const label = context.labelOf(item);
                  const key = 'ref' in item ? `ref:${item.ref}|${item.condition ?? ''}` : itemKey(item);
                  return (
                    <li key={key}>
                      <Button
                        size="sm"
                        variant="ghost"
                        icon="plus"
                        onClick={() => addItem('ref' in item ? { key, label, ref: item.ref, ...(item.condition ? { condition: item.condition } : {}) } : { key, label, name: item.name, details: textDetails(item) })}
                      >
                        {`${item.quantity} ${label}`}
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="space-y-2">
              <SearchField label={t.itemSearch} value={search} onChange={setSearch} placeholder={t.itemSearchPlaceholder} clearLabel={t.itemSearchClear} />
              {search.trim() && (
                <ul className="divide-y divide-line-subtle rounded-lg border border-line-subtle bg-surface">
                  {matches.length === 0 ? (
                    <li className="px-3 py-2 text-xs text-fg-muted">{t.itemNoMatch}</li>
                  ) : (
                    matches.map((option) => (
                      <li key={option.ref}>
                        <button
                          type="button"
                          className="realm-dashboard-row w-full px-3 py-2 text-left text-sm text-fg"
                          onClick={() => {
                            const condition = context.defaultCondition;
                            addItem({
                              key: `ref:${option.ref}|${condition ?? ''}`,
                              label: context.labelOf({ ref: option.ref, quantity: 1, ...(condition ? { condition } : {}) }),
                              ref: option.ref,
                              ...(condition ? { condition } : {}),
                            });
                            setSearch('');
                          }}
                        >
                          <ItemPicture itemRef={option.ref} content={context.content} />
                          <span>{option.label}</span>
                        </button>
                      </li>
                    ))
                  )}
                </ul>
              )}
            </div>
            <div className="space-y-2">
              {freeTextAllowed ? (
                <div className="flex items-end gap-2">
                  <TextField label={t.freeText} value={freeText} onChange={setFreeText} maxLength={INVENTORY_LIMITS.name} hint={t.freeTextHint} className="flex-1" />
                  <Button
                    size="sm"
                    variant="secondary"
                    icon="plus"
                    disabled={!freeText.trim()}
                    className="mb-7"
                    onClick={() => {
                      const name = freeText.trim();
                      addItem({ key: `name:${name.toLocaleLowerCase(lang)}`, label: name, name });
                      setFreeText('');
                    }}
                  >
                    {t.freeTextAdd}
                  </Button>
                </div>
              ) : (
                <p className="text-xs text-fg-muted">{t.freeTextLocked}</p>
              )}
            </div>
          </div>
        )}

        {data.items.length === 0 ? (
          <p className="text-xs text-fg-muted">{t.noItems}</p>
        ) : (
          <ul className="space-y-3">
            {data.items.map((row) => {
              const shares = shareItem(row.quantity ?? 0, recipients.map((recipient) => recipient.key), row.mode, row.individual);
              return (
                <li key={row.key} className="space-y-3 rounded-lg border border-line-subtle bg-surface p-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="flex items-center gap-2 text-sm font-semibold text-fg">
                      <ItemPicture itemRef={row.ref ?? null} content={context.content} />
                      {row.label}
                      {!row.ref && <span className="text-2xs font-normal text-fg-muted">· {t.freeTextTag}</span>}
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      icon="trash"
                      aria-label={formatMessage(t.remove, { item: row.label })}
                      onClick={() => update({ items: data.items.filter((entry) => entry.key !== row.key) })}
                    />
                  </div>
                  {isDm && row.ref && context.stages.length > 0 && (
                    <SelectField
                      label={direction === 'give' ? dictionary.itemConditions.newCondition : dictionary.itemConditions.takeCondition}
                      value={row.condition ?? context.defaultCondition ?? ''}
                      options={context.stages.map((stage) => ({ value: stage.id, label: stageName(stage, dictionary.itemConditions.stages) }))}
                      onChange={(condition) => {
                        const key = `ref:${row.ref}|${condition}`;
                        if (data.items.some((entry) => entry.key === key && entry.key !== row.key)) return;
                        setItem(row.key, { condition, key, label: context.labelOf({ ref: row.ref!, quantity: 1, condition }) });
                      }}
                      className="max-w-xs"
                    />
                  )}
                  <ShareControls
                    choice={row.mode === 'each' ? { mode: 'each', split: 'equal' } : { mode: 'split', split: row.mode === 'individual' ? 'individual' : 'equal' }}
                    onChange={(choice) => setItem(row.key, { mode: choice.mode === 'each' ? 'each' : choice.split === 'individual' ? 'individual' : 'equal' })}
                    recipients={recipients}
                    percents={{}}
                    onPercents={() => undefined}
                    t={t}
                    noPercent
                  />
                  {row.mode === 'individual' ? (
                    <div className="flex flex-wrap gap-3">
                      {recipients.map((recipient) => (
                        <NumberField
                          key={recipient.key}
                          label={formatMessage(t.quantityFor, { item: row.label, name: recipient.name })}
                          value={row.individual[recipient.key] ?? null}
                          onChange={(value) => setItem(row.key, { individual: { ...row.individual, [recipient.key]: value } })}
                          min={0}
                          max={INVENTORY_LIMITS.quantity}
                          optional
                          className="w-48"
                        />
                      ))}
                    </div>
                  ) : (
                    <>
                      <NumberStepper
                        value={row.quantity ?? 1}
                        min={1}
                        max={INVENTORY_LIMITS.quantity}
                        onChange={(quantity) => setItem(row.key, { quantity })}
                        label={formatMessage(t.quantity, { item: row.label })}
                        decreaseLabel={`${row.label} -1`}
                        increaseLabel={`${row.label} +1`}
                      />
                      {shares.remainder > 0 && <p className="text-2xs text-fg-muted">{formatMessage(remainderLabel, { remainder: `${shares.remainder} ${row.label}` })}</p>}
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {data.items.length > 0 && recipients.length > 0 && (
          <ItemShares
            shares={[
              ...givingChest.map((chest) => ({ ...chest, ...itemsOf(chest.key, storageHeld, chestChange.items) })),
              ...recipients.map((recipient) => ({ ...recipient, ...itemsOf(recipient.key, before(recipient.key), plan.items[recipient.key] ?? []) })),
            ]}
            faces={context.faces}
            content={context.content}
            labelOf={context.labelOf}
            t={t}
            lang={lang}
          />
        )}
        {papers(true)}
        <TextField label={t.reason} value={data.reason} onChange={(reason) => update({ reason })} placeholder={t.reasonPlaceholder} maxLength={INVENTORY_LIMITS.reason} />
      </div>
    ),
  };

  // ---------------------------------------------------------------------------
  // Review
  // ---------------------------------------------------------------------------

  const nothing =
    Object.values(plan.xp).every((amount) => amount === 0) &&
    Object.values(plan.coins).every((purse) => Object.keys(purse).length === 0) &&
    Object.values(plan.items).every((list) => list.length === 0) &&
    plan.short.length === 0 &&
    leaving.length === 0;
  // Only papers find their way without recipients
  const unaddressed = recipients.length === 0 && (data.items.length > 0 || Object.keys(positive(data.coins)).length > 0 || (data.xp ?? 0) > 0);

  const stepReview: WizardStep<DistributionData> = {
    key: 'review',
    label: t.steps.review,
    validate: () =>
      unaddressed
        ? t.chooseRecipients
        : nothing
        ? t.nothing
        : plan.short.length > 0
          ? formatMessage(t.notEnough, { characters: plan.short.join(', ') })
          : plan.storageShort.length > 0
            ? formatMessage(t.storageShort, { what: plan.storageShort.join(', ') })
            : goneFromNpcs
              ? goneFromNpcs
              : null,
    render: () => (
      <div className="space-y-5">
        <WizardStepHeader title={t.steps.review} description={t.reviewIntro} />
        {!isDm && <Alert tone="info">{t.unknownBefore}</Alert>}
        {leaderPartyId && storageHeld && (
          <ReviewCard
            name={storageName(leaderPartyId)}
            before={context.unread.has(partyHolder(leaderPartyId)) ? null : storageHeld}
            unread={context.unread.has(partyHolder(leaderPartyId))}
            change={chestChange}
            xp={null}
            context={context}
            t={t}
            c={c}
            lang={lang}
          />
        )}
        <ul className="grid gap-4 xl:grid-cols-2">
          {recipients.filter(({ key }) => !onlyPaper(key)).map((recipient) => {
            const partly = context.unread.has(recipient.key);
            const held = partly ? null : before(recipient.key);
            const xp = plan.xp[recipient.key] ?? 0;
            const standing = xp !== 0 && !recipient.key.startsWith('party:') ? xpStanding(recipient.key) : null;
            return (
              <li key={recipient.key}>
                <ReviewCard
                  name={recipient.name}
                  before={held}
                  unread={partly}
                  change={{ coins: plan.coins[recipient.key] ?? {}, items: plan.items[recipient.key] ?? [] }}
                  xp={xp !== 0 ? { amount: xp, before: standing } : null}
                  short={plan.short.includes(recipient.name)}
                  context={context}
                  t={t}
                  c={c}
                  lang={lang}
                />
              </li>
            );
          })}
          {fromNpcs.map(({ npcId, coins, items }) => (
            <li key={`from:${npcId}`}>
              <ReviewCard
                name={formatMessage(t.leaves, { name: nameOf(npcId) })}
                before={context.unread.has(npcId) ? null : before(npcId)}
                unread={context.unread.has(npcId)}
                change={{ coins, items }}
                xp={null}
                context={context}
                t={t}
                c={c}
                lang={lang}
              />
            </li>
          ))}
        </ul>
        {papers(false)}
        {data.reason.trim() && (
          <p className="text-xs text-fg-secondary">
            {t.reason}: {data.reason.trim()}
          </p>
        )}
      </div>
    ),
  };

  const steps = [stepRecipients, ...(leaderPartyId ? [] : [stepXp]), stepCoins, stepItems, stepReview];

  // ---------------------------------------------------------------------------
  // Saving
  // ---------------------------------------------------------------------------

  /**
   * After a storage changed while saving: reads it again and answers whom to
   * write for, or null when it doesn't hold what is taken any more or not
   * all of it opens here
   */
  const readStorages = async (keys: CampaignKeys, taken: ReadonlyMap<string, readonly TransferLine[]>): Promise<InventoryResponse | null> => {
    const partyIds = [...taken.keys()];
    const response = await fetchInventory(campaignId, [], partyIds);
    const opened = await openInventory(campaignId, response, isDm ? { kind: 'dm', keys } : { kind: 'owner', identity });
    const { entries } = opened;
    const closed = unreadOf(opened);
    props.onReread(partyIds.map(partyHolder), response, entries, closed);
    const gap = partyIds.some((id) => response.storageChanges?.[id] === undefined) ? 'waiting' : closed.size > 0 ? 'unreadable' : null;
    if (gap || ![...taken].every(([id, lines]) => storageCovers(entries, id, lines, book, context.conditions))) {
      // The notice about unread entries says it itself, unless the member already agreed to go on without them
      const asks = gap === 'unreadable' && needsConsent(closed, partyIds.map(partyHolder), accepted);
      if (asks) focusTarget('[data-unread-notice]');
      // A leader's page says so itself as long as keys are missing (`lacking`)
      else if (gap !== 'waiting' || isDm) setNotice({ tone: 'warning', message: gap === 'waiting' ? dictionary.partyStorage.gap.waiting : gap === 'unreadable' ? t.unread.changed : dictionary.partyStorage.notEnough });
      setSubmitting(false);
      return null;
    }
    return withStorages(context.response, response);
  };

  /**
   * Reads the inventories of the defeated NPCs again right before saving:
   * another DM may have taken something from them. Null when more is handed
   * out than there still is, or an entry doesn't open; the page says so
   */
  const readNpcs = async (keys: CampaignKeys): Promise<{ response: InventoryResponse; taken: typeof fromNpcs } | null> => {
    const npcIds = spoils.map(({ npcId }) => npcId);
    if (direction !== 'give' || npcIds.length === 0) return { response: context.response, taken: [] };
    const response = await fetchInventory(campaignId, npcIds);
    const opened = await openInventory(campaignId, response, { kind: 'dm', keys });
    const closed = unreadOf(opened);
    props.onReread(npcIds, response, opened.entries, closed);
    if (needsConsent(closed, npcIds, accepted)) {
      focusTarget('[data-unread-notice]');
      setSubmitting(false);
      return null;
    }
    const { taken, gone } = npcLoot(opened.entries);
    if (gone) {
      setNotice({ tone: 'warning', message: gone });
      setSubmitting(false);
      return null;
    }
    return { response: withStorages(context.response, response), taken };
  };
  /** Experience points on their way; a second try counts them once */
  const awarding = useRef<Sending<{ amounts: Record<string, number>; reason: string }> | null>(null);

  const submit = async () => {
    setSubmitting(true);
    setNotice(null);
    const reason = data.reason.trim();
    let xpChanged = false;
    try {
      // Not those of the page load: the campaign may have new keys since then
      const keys = await ensureCampaignKeys(campaignId, identity);
      if (leaderPartyId) {
        const parts = characters
          .map((id) => ({ characterId: id, coins: plan.coins[id] ?? {}, items: plan.items[id] ?? [] }))
          .filter((part) => Object.keys(part.coins).length > 0 || part.items.length > 0);
        const sent = await sendOnTop(
          context.response,
          (response) => recordPartyTransfer(campaignId, keys, identity, response, leaderPartyId, 'leader', parts, reason),
          () => readStorages(keys, new Map([[leaderPartyId, parts]])),
        );
        if (!sent) return;
      } else {
        // Where the last try may have arrived the ledger tells; nothing goes out before that is clear
        if (awarding.current?.state === 'unclear') await settleAward(campaignId, keys, identity, awarding.current);
        const xp = { amounts: plan.xp, reason };
        const attempt = awarding.current?.state === 'stored' ? awarding.current : sendingOf(awarding.current, xp);
        awarding.current = attempt;
        // Everything the experience points need is read before anything is stored: all of it or nothing
        const award = await prepareAward(campaignId, keys, identity, attempt.plan.amounts, (id) => context.levels.get(id));
        xpChanged = attempt.state === 'stored' && JSON.stringify(attempt.plan) !== JSON.stringify(xp);
        const drafts: ChangeDraft[] = [];
        for (const recipient of recipients) {
          const coins = plan.coins[recipient.key] ?? {};
          const items = plan.items[recipient.key] ?? [];
          if (Object.keys(coins).length === 0 && items.length === 0) continue;
          const holder = recipient.key.startsWith('party:') ? { partyId: recipient.key.slice('party:'.length) } : { characterId: recipient.key };
          drafts.push({ id: uuidV7(), ...holder, coins, items, reason } as ChangeDraft);
        }
        // In the same step, so nothing is in two places
        const npcSide = stored.current ? { response: context.response, taken: [] } : await readNpcs(keys);
        if (!npcSide) return;
        for (const { npcId, coins, items } of npcSide.taken) drafts.push({ id: uuidV7(), characterId: npcId, coins, items, reason });
        // Taking something away is no loot, so the fight stays open for it
        if (loot?.fight && direction === 'give') {
          if (!stored.current) {
            sending.current = lootSendingOf(sending.current, JSON.stringify([plan.coins, plan.items, plan.xp, reason]), uuidV7);
            await recordFightLoot(campaignId, keys, identity, npcSide.response, loot.fight, drafts, sending.current.id);
            stored.current = true;
          }
        } else if (drafts.length > 0 && !stored.current) {
          const taken = new Map(direction === 'take' ? drafts.flatMap((draft) => (draft.partyId ? [[draft.partyId, [negateLine(draft)]] as const] : [])) : []);
          const sent = await sendOnTop(
            npcSide.response,
            (response) => recordInventoryChanges(campaignId, keys, identity, response, drafts, uuidV7()),
            () => readStorages(keys, taken),
          );
          if (!sent) return;
          stored.current = true;
        }
        if (award) await storeAward(campaignId, keys, identity, award, attempt.plan.reason, attempt);
      }
      // The quest parts or the plundered shop are booked only now; the
      // distribution itself is saved, so a failure here only warns.
      const source = sourceToBook(loot, direction);
      if (source) {
        try {
          // Only loot needs the writers of quests and shops
          const { bookLoot } = await import('../../../lib/items/lootBooking');
          const moved = await bookLoot(campaignId, source, leaving, keys, identity);
          if (moved && moved.given.length < leaving.length) queueToast(formatMessage(moved.unsure.length > 0 ? t.papers.unsure : moved.left.length > 0 ? t.papers.left : t.papers.gone, { given: moved.given.length, total: leaving.length }), 'warning');
        } catch (err) {
          console.error('[distribution] Booking the source failed:', err);
          queueToast(source.kind === 'quest' ? t.bookingQuestFailed : t.bookingShopFailed, 'warning');
        }
      }
      if (xpChanged) queueToast(t.xpStored, 'warning');
      else queueToast(t.done);
      window.location.assign(props.backHref);
    } catch (err) {
      console.error('[distribution] Saving failed:', err);
      const locked = lockedChest(err);
      setNotice({ tone: 'danger', message: err instanceof LevelUnknownError && !stored.current ? formatMessage(t.levelUnknown, { names: new Intl.ListFormat(lang, { type: 'conjunction' }).format(props.records.filter(({ id }) => err.characterIds.includes(id)).map(withPlayer)) }) : awarding.current?.state === 'unclear' ? t.xpUnclear : stored.current ? t.xpMissing : isLootDistributed(err) ? t.lootDistributed : err instanceof InventoryError && err.message === 'owner-keys-missing' ? t.ownerKeysMissing : locked ? t[locked] : isTooLarge(err) ? dictionary.trades.tooLarge : t.failed });
      setSubmitting(false);
    }
  };

  return (
    <Wizard
      title={leaderParty ? formatMessage(t.leaderTitle, { party: parties.nameOf(leaderParty.name) }) : t.wizardTitle}
      subtitle={leaderPartyId ? t.leaderSubtitle : t.wizardSubtitle}
      icon="package"
      steps={steps}
      data={data}
      onUpdate={update}
      labels={dictionary.wizard}
      submitLabel={t.submit}
      submittingLabel={t.submitting}
      isSubmitting={submitting}
      onSubmit={() => void submit()}
      cancelHref={props.backHref}
      isDirty={data !== INITIAL}
      askDiscard={({ stay, leave }) => <CancelDialog dictionary={dictionary} stillOffered={loot?.stillOffered === true} onStay={stay} onLeave={leave} />}
      notice={lackingNotice ?? notice}
      contentTopSays={uncertain.length > 0 ? lockedText : null}
      stopped={!isDm && (locked || context.lacking === true)}
      contentTop={unread.length > 0 && <UnreadNotice t={t} lang={lang} holders={leftToDm ? [] : unread} states={context.unread} lockedText={uncertain.length > 0 ? lockedText : null} accepted={!locked} onAccept={isDm ? accept : null} />}
    />
  );
}

interface UnreadNoticeProps {
  t: TranslationDictionary['distribution'];
  lang: string;
  /** Named one by one; none where `lockedText` says it all */
  holders: readonly Recipient[];
  states: UnreadHolders;
  /** What stops the member while something comes from one of them; null when nothing does */
  lockedText: string | null;
  accepted: boolean;
  /** Null where the member can't go on without them */
  onAccept: ((on: boolean) => void) | null;
}

/** Says whose entries don't open yet or never will, and lets the member go on where that would stop them */
function UnreadNotice({ t, lang, holders, states, lockedText, accepted, onAccept }: UnreadNoticeProps) {
  const list = new Intl.ListFormat(lang, { type: 'conjunction' });
  return (
    <div className="mb-6" data-unread-notice data-open-choice={lockedText && !accepted ? 'true' : undefined}>
      <Alert tone="warning">
        <div className="space-y-2">
          {(['waiting', 'damaged'] as const).map((state) => {
            const names = holders.filter((holder) => states.get(holder.key)?.state === state).map((holder) => holder.name);
            return names.length > 0 && <p key={state}>{formatMessage(t.unread[state], { names: list.format(names) })}</p>;
          })}
          <p>{lockedText ?? t.unread.giving}</p>
          {lockedText && onAccept && <Checkbox checked={accepted} onChange={onAccept} label={t.unread.anyway} description={t.unread.anywayHint} />}
        </div>
      </Alert>
    </div>
  );
}

interface ReviewCardProps {
  name: string;
  before: Holdings | null;
  change: { coins: Purse; items: ItemChange[] };
  xp: { amount: number; before: number | null } | null;
  short?: boolean;
  /** Not all entries open, so what the holder has isn't known */
  unread?: boolean;
  context: WizardContext;
  t: TranslationDictionary['distribution'];
  c: TranslationDictionary['currencies'];
  lang: string;
}

/** One holder: before, change and after */
function ReviewCard({ name, before, change, xp, short, unread, context, t, c, lang }: ReviewCardProps) {
  const { book, labelOf } = context;
  const draft = { v: 2, id: '00000000-0000-7000-8000-000000000000', characterId: '00000000-0000-7000-8000-000000000000', coins: change.coins, items: change.items, reason: '' } as InventoryChange;
  const after = before ? applyHoldings(before, draft, book, context.defaultCondition) : null;
  const empty = Object.keys(change.coins).length === 0 && change.items.length === 0 && !xp;
  // Text items by their name: a typed name takes from all of them
  const groupKey = (item: HeldItem | ItemChange) => ('ref' in item ? itemKey(item) : item.name.toLocaleLowerCase());
  const touched = new Set(change.items.map(groupKey));
  const relevant = (items: readonly HeldItem[]) => items.filter((item) => touched.has(groupKey(item)));
  return (
    <div className={`space-y-2 rounded-xl border bg-surface p-4 ${short ? 'border-warning-line' : 'border-line'}`}>
      <h3 className="font-serif text-base font-bold text-heading">{name}</h3>
      {short && <p className="text-xs text-warning">{t.notEnoughFor}</p>}
      {unread && <p className="text-xs text-warning">{t.unread.card}</p>}
      {empty ? (
        <p className="text-xs text-fg-muted">{t.noChange}</p>
      ) : (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
          {xp && (
            <>
              <dt className="text-fg-muted">{t.xpShort}</dt>
              <dd className="text-fg">
                {xp.before !== null
                  ? formatMessage(t.xpChange, { before: xp.before.toLocaleString(lang), after: (xp.before + xp.amount).toLocaleString(lang), amount: `${xp.amount > 0 ? '+' : ''}${xp.amount.toLocaleString(lang)}` })
                  : `${xp.amount > 0 ? '+' : ''}${xp.amount.toLocaleString(lang)}`}
              </dd>
            </>
          )}
          {Object.keys(change.coins).length > 0 && (
            <>
              <dt className="text-fg-muted">{t.change}</dt>
              <dd className="text-fg">{signedPurse(change.coins, book, c, lang)}</dd>
              {before && after && (
                <>
                  <dt className="text-fg-muted">{t.before}</dt>
                  <dd className="text-fg-secondary">{formatPurse(before.coins, book, c, lang) || '0'}</dd>
                  <dt className="text-fg-muted">{t.after}</dt>
                  <dd className="font-semibold text-fg">{formatPurse(after.coins, book, c, lang) || '0'}</dd>
                </>
              )}
            </>
          )}
          {change.items.length > 0 && (
            <>
              <dt className="text-fg-muted">{t.items}</dt>
              <dd className="text-fg">{itemsText(change.items, labelOf, lang, true)}</dd>
              {before && after && (
                <>
                  <dt className="text-fg-muted">{t.before}</dt>
                  <dd className="text-fg-secondary">{itemsText(relevant(before.items), labelOf, lang) || '0'}</dd>
                  <dt className="text-fg-muted">{t.after}</dt>
                  <dd className="font-semibold text-fg">{itemsText(relevant(after.items), labelOf, lang) || '0'}</dd>
                </>
              )}
            </>
          )}
        </dl>
      )}
    </div>
  );
}

/** Holdings after one more change */
function applyHoldings(before: Holdings, change: InventoryChange, book: CurrencyBook, defaultCondition: string | null = null): Holdings {
  const seed: InventoryChange = {
    v: 2,
    id: '00000000-0000-7000-8000-000000000001',
    characterId: change.characterId ?? '00000000-0000-7000-8000-000000000000',
    coins: before.coins,
    items: before.items as ItemChange[],
    reason: '',
  };
  return applyInventoryChanges({ items: [], coins: 0 }, [seed, change], book, defaultCondition);
}

export default withRules(DistributionWizard);
