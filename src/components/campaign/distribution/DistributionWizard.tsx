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
import { LoadingNote } from '../../base/Placeholder';
import PictureRow from '../../base/PictureRow';
import { later } from '../../base/Later';
import NumberField from '../../base/NumberField';
import SearchField from '../../base/SearchField';
import SegmentedControl from '../../base/SegmentedControl';
import SelectField from '../../base/SelectField';
import TextField from '../../base/TextField';
import Checkbox from '../../base/Checkbox';
import Wizard from '../../base/wizard/Wizard';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import type { WizardStep } from '../../base/wizard/types';
import IdentityGate from '../../identity/IdentityGate';
import HolderChecks, { type CheckableHolder } from '../shared/HolderChecks';
import { currencyName, formatPurse } from '../currency/labels';
import { usePartyData } from '../workspace/usePartyData';
import CoinAmounts from './CoinAmounts';
import type { ReviewedHolder } from './ReviewRows';
import { ShareControls, changeOf, itemsText, shareModeOf, type ItemRow, type Recipient, type ShareChoice } from './shared';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/base';
import '../../../i18n/parts/identity';
import '../../../i18n/parts/items';
import '../../../i18n/parts/npcs';
import '../../../i18n/parts/players';
import '../../../i18n/parts/trades';
import type { TranslationDictionary } from '../../../i18n/en';
import type { Identity } from '../../../lib/crypto/identity';
import { itemShares, lackingIn } from '../../../lib/campaign/shareHoldings';
import { OPEN_INVITES_EVENT } from '../../../lib/ui/campaignEvents';
import { uuidV7 } from '../../../lib/crypto/campaignContent';
import { ensureCampaignKeys, type CampaignKeys } from '../../../lib/campaign/keys';
import { ADVANCEMENT_LIMITS, standingOf } from '../../../lib/campaign/advancements';
import { loadLedger, type OpenLedger } from '../../../lib/campaign/advancementStore';
import { LevelUnknownError } from '../../../lib/campaign/trustedEntries';
import { INVENTORY_LIMITS, itemKey, negateLine, textDetails, type HeldItem, type Holdings, type ItemChange, type TransferLine } from '../../../lib/campaign/inventory';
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
import { LedgerWaitsError, prepareAward, settleAward, storeAward } from '../../../lib/campaign/distributionAward';
import { DISTRIBUTION, entryIdOf, isInLedger, sendOnce, sendingOf, settle, type Sending } from '../../../lib/campaign/distributionSending';
import { isLootDistributed, recordFightLoot } from '../../../lib/campaign/distributionLoot';
import { needsConsent, rereadUnread, unreadIds, unreadOf, type UnreadHolders } from '../../../lib/campaign/distributionUnread';
import { STANDARD_CURRENCY, addPurses, coinKey, currencyOf, largestCoins, splitCoinKey, takeFromPurse, type CurrencyBook, type Purse } from '../../../lib/campaign/currency';
import { loadCurrencyBook } from '../../../lib/campaign/currencyStore';
import { percentsValid, shareAmount, shareCoins, shareItem } from '../../../lib/campaign/distribution';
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
import { fetchCheckedNpcs } from '../../../lib/npcs/formerValues';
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
import { handedText } from '../../quests/handedText';
import { ItemsKeptError, sourceToBook, type LootPrefill } from '../../../lib/items/lootPrefill';
import type { NpcHoldings } from '../../../lib/items/npcLoot';
import { takeLootPrefill } from '../../../lib/items/lootPrefillRead';
import { trinketOf } from '../../../lib/encounters/trinkets';
import { localize } from '../../../lib/srd/content';
import { useChestGap } from './useChestGap';
import '../../../styles/campaign.css';

// Bars, stacks and pictures come after the first step
const XpShares = later(() => import('./XpShares'), { ahead: true, spinner: true });
const CoinShares = later(() => import('./CoinShares'), { ahead: true, spinner: true });
const ItemRows = later(() => import('./ItemRows'), { ahead: true, spinner: true });
const ReviewRows = later(() => import('./ReviewRows'), { ahead: true, spinner: true });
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
const PaidDialog = later(() => import('./PaidDialog'));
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
  /** `disabled`: loot that names it keeps it, the search leaves it out */
  itemOptions: { ref: string; label: string; armor: boolean; disabled?: true }[];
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
        .all('item')
        .map((entry) => ({ ref: entry.ref, label: labels.entry('item', entry.ref), armor: Boolean(entry.data.armor), ...(entry.disabled ? { disabled: true as const } : {}) }))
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
        const npcList = await fetchCheckedNpcs(campaignId, keys, identity);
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
      <LoadingNote>{t.loading}</LoadingNote>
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

/** Coins and items as they went out; the experience points settle a fight that gave nothing else */
interface SentGoods extends Pick<Plan, 'coins' | 'items' | 'xp'> {
  direction: 'give' | 'take';
  reason: string;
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
  /** Leader mode: the coins and items the chest lacks, as text */
  chestCoins: string;
  chestItems: string;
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
  const sending = useRef<Sending<SentGoods> | null>(null);
  const isStored = () => sending.current?.state === 'stored';
  /** This distribution as the quest or the shop names it while it hands out what comes from there */
  const [claim] = useState(uuidV7);
  const [handedOut, setHandedOut] = useState<'paid' | 'started' | null>(null);
  const [notice, setNotice] = useState<{ tone: 'danger' | 'warning'; message: string } | null>(null);
  const lackingText = context.lacking ? dictionary.partyStorage.gap.waitingLeader : null;
  const lackingNotice = useMemo(() => (lackingText ? { tone: 'warning' as const, message: lackingText } : null), [lackingText]);
  /** Entries that don't open and the member goes on without; one that turns up later asks again */
  const [accepted, setAccepted] = useState<readonly string[]>([]);
  const [search, setSearch] = useState('');
  const [freeText, setFreeText] = useState('');
  /** The field for an item of one's own is open */
  const [writing, setWriting] = useState(false);
  /** The item chosen last flies to those who get it */
  const [added, setAdded] = useState<string | null>(null);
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
  /** Parties of a character, for its row */
  const partiesOf = (id: string) => parties.parties.filter((party) => !inactive.has(party.id) && membersOf(party.id, parties.memberships).has(id)).map((party) => partyName(party.id)).join(' · ');
  const pickable = props.records
    .filter((record) => (leaderPartyId ? leaderMembers.includes(record.id) : true))
    .filter((record) => record.status === 'complete')
    .map((record) => ({ id: record.id, name: nameOf(record.id), detail: leaderPartyId ? props.members.find((member) => member.id === record.owner.id)?.name : partiesOf(record.id) || t.noParty }))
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
  const xpWaits = (ledger: Pick<OpenLedger, 'handle'>) => (ledger.handle ? t.xpWaits.unconfirmed : t.xpWaits.unreadable);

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
  const leftToDm = !isDm && uncertain.some((giver) => context.unread.get(giver.key)?.state !== 'waiting');
  const unconfirmed = uncertain.every((giver) => context.unread.get(giver.key)?.state === 'unconfirmed');
  const lockedText = leftToDm ? (unconfirmed ? t.unread.unconfirmedLeader : t.unread.damagedLeader) : leaderPartyId ? t.unread.lockedLeader : t.unread.locked;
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
      if (shares.remainder > 0) itemRemainders.push(itemsText([changeOf(row, shares.remainder)], context.labelOf, lang));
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
    const lacks = storageHeld ? lackingIn(storageHeld, { coins: addPurses(...Object.values(coins)), items: Object.values(items).flat() }, context.defaultCondition) : null;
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
      chestCoins: lacks ? formatPurse(lacks.coins, book, c, lang) : '',
      chestItems: lacks ? itemsText(lacks.items, context.labelOf, lang) : '',
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `before` reads context, of which only the entries change
  }, [data, book, direction, context.entries, characters.join(), npcs.join(), storages.join()]);

  /** What leaves the inventories of the defeated NPCs with this distribution, and what to say when more is handed out than they still have */
  const npcLoot = (entries: readonly OpenedEntry[]) => {
    const { npcLoot: rules } = context;
    if (direction !== 'give' || spoils.length === 0 || !rules) return { taken: [], gone: '' };
    // What this page sent already doesn't count: an answer may have got lost, and the server takes it only once
    const others = entries.filter(({ entry }) => !entry.distributionId || entry.distributionId !== sending.current?.entryIds[DISTRIBUTION]);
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
    if (!context.ledger || context.ledger.unreadable || (level === undefined && !context.ledger.ledger.characters[id])) return null;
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
  const people: CheckableHolder[] = pickable.filter(({ id }) => !inactive.has(id)).map(({ id, name, detail }) => ({ key: id, name, detail, picture: context.faces.get(id) }));
  /** "42 GP · Items: 9" */
  const heldText = (id: string): string | undefined => {
    if (context.unread.has(partyHolder(id))) return undefined;
    const held = holdingsOf(context.entries, partyHolder(id), book, undefined, context.conditions);
    const pieces = held.items.reduce((sum, item) => sum + item.quantity, 0);
    return [formatPurse(held.coins, book, c, lang), pieces > 0 && formatMessage(t.itemCount, { count: pieces.toLocaleString(lang) })].filter(Boolean).join(' · ') || t.chestEmpty;
  };
  const chests: CheckableHolder[] = storageParties.map((party) => ({ key: partyHolder(party.id), name: storageName(party.id), detail: hasMembers(party.id) ? heldText(party.id) : t.storageNoMembers, disabled: !hasMembers(party.id) }));

  const recipientsTitle = direction === 'take' ? t.steps.takeFrom : t.steps.recipients;
  const stepRecipients: WizardStep<DistributionData> = {
    key: 'recipients',
    hideAside: true,
    label: recipientsTitle,
    validate: () => (recipients.length === 0 && !plundered?.papersOnly ? t.chooseRecipients : locked ? lockedText : null),
    render: () => (
      <div className="space-y-6">
        <WizardStepHeader title={recipientsTitle} />
        {loot?.result === 'defeat' && <Alert tone="info">{t.afterDefeat}</Alert>}
        {(loot?.trinkets?.length ?? 0) > 0 && <Alert tone="info">{t.trinketFound}</Alert>}
        {carriers.length > 0 && (
          <Alert tone="info">{formatMessage(t.fromNpcs, { names: new Intl.ListFormat(lang).format(carriers.map(({ npcId }) => nameOf(npcId))) })}</Alert>
        )}
        {!leaderPartyId && !loot && (
          <SegmentedControl
            className="realm-segmented--fill"
            label={t.direction}
            value={data.direction}
            onChange={(next) => update({ direction: next })}
            options={[
              { value: 'give', label: t.give },
              { value: 'take', label: t.take },
            ]}
          />
        )}
        <div className={leaderPartyId ? undefined : 'grid items-start gap-x-8 gap-y-6 xl:grid-cols-2'}>
          <HolderChecks
            title={leaderPartyId ? t.partyMembers : t.recipients}
            holders={people}
            chosen={data.characters}
            onChange={(next) => update({ characters: next })}
            groups={leaderPartyId ? [] : storageParties.map((party) => ({ key: party.id, name: partyName(party.id), members: people.filter(({ key }) => membersOf(party.id, parties.memberships).has(key)).map(({ key }) => key) })).filter(({ members }) => members.length > 0)}
            empty={t.noCharacters}
            t={t}
            lang={lang}
          />
          {!leaderPartyId && (
            <div className="space-y-6">
              {storageParties.length > 0 && (
                <HolderChecks title={t.storages} holders={chests} chosen={storages.map(partyHolder)} onChange={(next) => update({ storages: next.map((key) => key.slice('party:'.length)) })} t={t} lang={lang} />
              )}
              {context.npcs.length > 0 && (
                <HolderChecks
                  title={t.npcs}
                  holders={context.npcs.map((npc) => ({ key: npc.id, name: npc.name, detail: npc.role || undefined, picture: context.faces.get(npc.id) }))}
                  chosen={data.npcs}
                  onChange={(next) => update({ npcs: next })}
                  first={3}
                  t={t}
                  lang={lang}
                />
              )}
            </div>
          )}
        </div>
        <TextField label={t.reason} value={data.reason} onChange={(reason) => update({ reason })} placeholder={t.reasonPlaceholder} maxLength={INVENTORY_LIMITS.reason} />
        {leaderPartyId && <p className="text-xs text-fg-secondary">{t.leaderHint}</p>}
      </div>
    ),
  };

  const xpLabel = (mode: ReturnType<typeof shareModeOf>) => (mode === 'each' ? (direction === 'take' ? t.xpAmounts.from : t.xpAmounts.each) : t.xpAmounts.total);

  const stepXp: WizardStep<DistributionData> = {
    key: 'xp',
    hideAside: true,
    label: t.steps.xp,
    validate: (current) =>
      current.xpShare.mode === 'split' && current.xpShare.split === 'percent' && (current.xp ?? 0) > 0 && !percentsValid(characters, current.xpPercents)
        ? t.percentInvalid
        : null,
    render: () => {
      const mode = shareModeOf(data.xpShare);
      return (
        <div className="space-y-5">
          <WizardStepHeader title={t.steps.xp} />
          {context.ledger?.unreadable && <Alert tone="warning">{xpWaits(context.ledger)}</Alert>}
          {characters.length === 0 ? (
            <Alert tone="info">{t.xpNoCharacters}</Alert>
          ) : (
            <>
              <ShareControls choice={data.xpShare} onChange={(xpShare) => update({ xpShare })} percents={{ recipients: characterRecipients, values: data.xpPercents, onChange: (xpPercents) => update({ xpPercents }) }} t={t} />
              {mode !== 'individual' && (
                <div className="realm-share-amount">
                  <NumberField label={xpLabel(mode)} hideLabel value={data.xp} onChange={(xp) => update({ xp })} min={0} max={ADVANCEMENT_LIMITS.xp} optional />
                  <span aria-hidden="true">{xpLabel(mode)}</span>
                </div>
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
              {recipients.length > characters.length && <p className="text-sm text-fg-secondary">{t.xpIntro}</p>}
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
  const chestShort = plan.chestCoins !== '';
  // Nobody hands out or takes more than there is: the step that asks for it and the last one stay closed
  const chestLacks = (what: string) => (what ? formatMessage(t.storageShort, { what }) : null);
  const coinsStop = plan.short.length > 0 ? formatMessage(t.notEnough, { characters: plan.short.join(', ') }) : chestLacks(plan.chestCoins);
  const itemsStop = plan.itemsShort.length > 0 ? formatMessage(t.itemsShort, { characters: plan.itemsShort.join(', ') }) : chestLacks(plan.chestItems);
  const itemsOf = (key: string, held: Holdings | null, items: readonly ItemChange[]) => ({ items: itemShares(context.unread.has(key) ? null : held, items, context.defaultCondition), known: held !== null && !context.unread.has(key) });

  const stepCoins: WizardStep<DistributionData> = {
    key: 'coins',
    label: t.steps.coins,
    validate: (current) =>
      current.coinShare.mode === 'split' && current.coinShare.split === 'percent' && Object.keys(positive(current.coins)).length > 0 && !percentsValid(recipients.map((recipient) => recipient.key), current.coinPercents)
        ? t.percentInvalid
        : null,
    blocked: coinsStop,
    render: () => {
      const mode = shareModeOf(data.coinShare);
      return (
        <div className="space-y-5">
          <WizardStepHeader title={t.steps.coins} />
          {storageHeld && uncertain.length > 0 && (
            <p className="text-xs text-fg-secondary">
              {t.unread.held}: {formatPurse(storageHeld.coins, book, c, lang) || t.unread.none}
            </p>
          )}
          {book.currencies.length > 1 && (
            <SelectField
              label={t.currency}
              value={currency.id}
              onChange={(next) => update({ currencyId: next, coins: {}, coinIndividual: {} })}
              options={book.currencies.map((entry) => ({ value: entry.id, label: currencyName(entry, c) }))}
              className="max-w-md"
            />
          )}
          <ShareControls choice={data.coinShare} onChange={(coinShare) => update({ coinShare })} percents={{ recipients, values: data.coinPercents, onChange: (coinPercents) => update({ coinPercents }) }} t={t} />
          {mode !== 'individual' && <CoinAmounts key={currency.id} currency={currency} values={data.coins} onChange={(coins) => update({ coins })} label={mode !== 'each' ? t.amountTotal : direction === 'take' ? t.amountFrom : t.amountEach} t={t} c={c} />}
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
                    <CoinAmounts
                      key={currency.id}
                      currency={currency}
                      values={data.coinIndividual[recipient.key] ?? {}}
                      onChange={(next) => update({ coinIndividual: { ...data.coinIndividual, [recipient.key]: next } })}
                      label={formatMessage(t.coinsFor, { name: recipient.name })}
                      hideLabel
                      t={t}
                      c={c}
                    />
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
          {(direction === 'take' || data.coinShare.mode === 'split') && <p className="text-xs text-fg-secondary">{direction === 'take' ? t.takeHint : t.splitHint}</p>}
        </div>
      );
    },
  };

  const matches = useMemo(() => {
    const query = search.trim().toLocaleLowerCase(lang);
    if (!query) return [];
    return context.itemOptions.filter((option) => !option.disabled && option.label.toLocaleLowerCase(lang).includes(query)).slice(0, MATCHES_SHOWN);
  }, [search, context.itemOptions, lang]);
  const addItem = (row: Omit<ItemRow, 'quantity' | 'mode' | 'individual'>) => {
    if (data.items.some((entry) => entry.key === row.key)) return;
    if (data.items.length >= INVENTORY_LIMITS.items) return;
    setAdded(row.key);
    update({ items: [...data.items, { ...row, quantity: 1, mode: 'each', individual: {} }] });
  };
  const setItem = (key: string, patch: Partial<ItemRow>) => update({ items: data.items.map((entry) => (entry.key === key ? { ...entry, ...patch } : entry)) });
  const setCondition = (row: ItemRow, condition: string) => {
    const key = `ref:${row.ref}|${condition}`;
    if (!row.ref || data.items.some((entry) => entry.key === key && entry.key !== row.key)) return;
    setItem(row.key, { condition, key, label: context.labelOf({ ref: row.ref, quantity: 1, condition }) });
  };
  const writeItem = () => {
    const name = freeText.trim();
    if (!name) return;
    addItem({ key: `name:${name.toLocaleLowerCase(lang)}`, label: name, name });
    setFreeText('');
    setWriting(false);
  };

  const stepItems: WizardStep<DistributionData> = {
    key: 'items',
    label: t.steps.items,
    blocked: itemsStop,
    validate: () => (Object.values(paperTo).some((to) => to === '') ? t.papers.undecided : null),
    render: () => (
      <div className="space-y-5">
        <WizardStepHeader title={t.steps.items} />
        {!storageHeld && (
          <div className="space-y-2">
            <SearchField label={t.itemSearch} value={search} onChange={setSearch} placeholder={t.itemSearchPlaceholder} clearLabel={t.itemSearchClear} />
            {search.trim() &&
              (matches.length === 0 ? (
                <p className="text-sm text-fg-secondary">{t.itemNoMatch}</p>
              ) : (
                <ul className="realm-surface realm-list-rule realm-picture-rows">
                  {matches.map((option) => (
                    <PictureRow
                      key={option.ref}
                      picture={<ItemPicture itemRef={option.ref} content={context.content} />}
                      name={option.label}
                      onOpen={() => {
                        const condition = context.defaultCondition;
                        addItem({
                          key: `ref:${option.ref}|${condition ?? ''}`,
                          label: context.labelOf({ ref: option.ref, quantity: 1, ...(condition ? { condition } : {}) }),
                          ref: option.ref,
                          ...(condition ? { condition } : {}),
                        });
                        setSearch('');
                      }}
                    />
                  ))}
                </ul>
              ))}
          </div>
        )}

        {data.items.length > 0 ? (
          <ItemRows
            rows={data.items}
            recipients={recipients}
            holders={[
              ...givingChest.map((chest) => ({ ...chest, ...itemsOf(chest.key, storageHeld, chestChange.items) })),
              ...recipients.map((recipient) => ({ ...recipient, ...itemsOf(recipient.key, before(recipient.key), plan.items[recipient.key] ?? []) })),
            ]}
            taking={direction === 'take'}
            added={added}
            pictures={context.faces}
            content={context.content}
            stages={isDm ? context.stages : []}
            defaultCondition={context.defaultCondition}
            onChange={setItem}
            onCondition={setCondition}
            onRemove={(key) => update({ items: data.items.filter((entry) => entry.key !== key) })}
            remainderText={remainderLabel}
            dictionary={dictionary}
            lang={lang}
          />
        ) : (
          !storageHeld && <p className="text-sm text-fg-secondary">{t.noItems}</p>
        )}

        {storageHeld ? (
          <section className="space-y-2">
            <h3 className="font-serif text-2xl font-medium text-heading">{uncertain.length > 0 ? t.unread.held : t.storageItems}</h3>
            {storageHeld.items.length === 0 ? (
              <p className="text-sm text-fg-secondary">{uncertain.length > 0 ? t.unread.none : t.storageEmpty}</p>
            ) : (
              <ul className="realm-surface realm-list-rule realm-picture-rows">
                {storageHeld.items.map((item) => {
                  const label = context.labelOf(item);
                  const key = 'ref' in item ? `ref:${item.ref}|${item.condition ?? ''}` : itemKey(item);
                  const chosen = data.items.some((entry) => entry.key === key);
                  return (
                    <PictureRow
                      key={key}
                      picture={<ItemPicture itemRef={'ref' in item ? item.ref : null} content={context.content} />}
                      name={label}
                      detail={formatMessage(dictionary.partyStorage.inStorage, { count: item.quantity.toLocaleString(lang) })}
                      end={
                        chosen ? (
                          <Icon name="check" size="1.25rem" className="mr-3 text-gold" />
                        ) : (
                          <Button
                            size="sm"
                            variant="ghost"
                            icon="plus"
                            aria-label={formatMessage(t.addItem, { item: label })}
                            onClick={() => addItem('ref' in item ? { key, label, ref: item.ref, ...(item.condition ? { condition: item.condition } : {}) } : { key, label, name: item.name, details: textDetails(item) })}
                          />
                        )
                      }
                    />
                  );
                })}
              </ul>
            )}
          </section>
        ) : writing ? (
          <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
            <TextField label={t.freeText} value={freeText} onChange={setFreeText} maxLength={INVENTORY_LIMITS.name} placeholder={t.freeTextHint} className="flex-1 basis-60" />
            <Button size="sm" variant="ghost" disabled={!freeText.trim()} onClick={writeItem}>
              {t.freeTextAdd}
            </Button>
          </div>
        ) : (
          <p className="text-center">
            <Button size="sm" variant="ghost" onClick={() => setWriting(true)}>
              {t.freeTextOpen}
            </Button>
          </p>
        )}
        {papers(true)}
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

  const reviewing = { pictures: context.faces, book, labelOf: context.labelOf, defaultCondition: context.defaultCondition, t, c, lang };
  const reviewed = ({ key, name }: Recipient, items = true): ReviewedHolder => {
    const amount = plan.xp[key] ?? 0;
    const partly = context.unread.has(key);
    return {
      key,
      name,
      before: partly ? null : before(key),
      unread: partly,
      change: { coins: plan.coins[key] ?? {}, items: items ? (plan.items[key] ?? []) : [] },
      xp: amount === 0 || key.startsWith('party:') ? null : { amount, before: xpStanding(key), level: context.levels.get(key) ?? null },
      short: plan.short.includes(name),
    };
  };
  const chestReviewed = ({ key, name }: Recipient): ReviewedHolder => ({ key, name, before: context.unread.has(key) ? null : storageHeld, unread: context.unread.has(key), change: { ...chestChange, coins: chestShort ? {} : chestChange.coins }, xp: null, short: chestShort });
  /** A defeated NPC, whose inventory the loot leaves */
  const npcReviewed = ({ npcId, coins, items }: (typeof fromNpcs)[number]): ReviewedHolder => ({ key: npcId, name: formatMessage(t.leaves, { name: nameOf(npcId) }), before: context.unread.has(npcId) ? null : before(npcId), unread: context.unread.has(npcId), change: { coins, items }, xp: null });
  /** The step where the first of it was entered */
  const entered = ({ xp, change }: ReviewedHolder) => (xp ? 'xp' : Object.keys(change.coins).length > 0 ? 'coins' : change.items.length > 0 ? 'items' : 'recipients');

  const stepReview: WizardStep<DistributionData> = {
    key: 'review',
    label: t.steps.review,
    blocked: coinsStop ?? itemsStop ?? (goneFromNpcs || null),
    validate: () => (unaddressed ? t.chooseRecipients : nothing ? t.nothing : null),
    hideAside: true,
    render: ({ goTo }) => (
      <div className="space-y-5">
        <WizardStepHeader title={t.steps.review} />
        {!isDm && <Alert tone="info">{t.unknownBefore}</Alert>}
        <div className="max-w-3xl space-y-4">
          <ReviewRows {...reviewing} holders={[...givingChest.map(chestReviewed), ...recipients.filter(({ key }) => !onlyPaper(key)).map((recipient) => reviewed(recipient)), ...fromNpcs.map(npcReviewed)]} onEdit={(holder) => goTo(entered(holder))} />
          {papers(false)}
          <div className="space-y-1 text-sm text-fg-secondary">
            {data.reason.trim() && (
              <p>
                {t.reason}: <b className="font-bold text-fg">{data.reason.trim()}</b>
              </p>
            )}
            <p>{t.reviewIntro}</p>
          </div>
        </div>
      </div>
    ),
  };

  /** What was entered on the steps before, on wide screens beside the step */
  const soFar = (step: string) => {
    if (step === 'coins') return <XpShares recipients={characterRecipients} cards={context.cards} standingOf={xpStanding} shares={plan.xp} mode="each" percents={{}} onPercents={() => undefined} individual={{}} onIndividual={() => undefined} remainder={null} t={t} lang={lang} />;
    return <ReviewRows {...reviewing} holders={recipients.map((recipient) => reviewed(recipient, false)).filter(({ xp, change }) => xp || Object.keys(change.coins).length > 0)} />;
  };
  const xpGiven = Object.values(plan.xp).some((amount) => amount !== 0);
  stepCoins.hideAside = !xpGiven;
  stepItems.hideAside = !xpGiven && Object.values(plan.coins).every((purse) => Object.keys(purse).length === 0);

  const steps = [stepRecipients, ...(xpUsed ? [stepXp] : []), stepCoins, stepItems, stepReview];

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
  /** Whether coins and items of an unclear attempt arrived; throws where nobody can tell */
  const lookFor = async (attempt: Sending<SentGoods>): Promise<boolean> => {
    const holders = Object.keys(attempt.entryIds).filter((key) => key !== DISTRIBUTION);
    const partyIds = holders.flatMap((key) => (key.startsWith('party:') ? [key.slice('party:'.length)] : []));
    // A leader reads the storage alone, and the server names the distribution: only an opened entry tells
    const response = await fetchInventory(campaignId, leaderPartyId ? [] : holders.filter((key) => !key.startsWith('party:')), partyIds);
    if (isInLedger(attempt, response.entries.map((entry) => ({ entry })), identity.userId)) return true;
    if (!leaderPartyId) return false;
    const opened = await openInventory(campaignId, response, { kind: 'owner', identity });
    if (isInLedger(attempt, opened.entries, identity.userId)) return true;
    if (opened.unread.length > 0 || response.storageChanges?.[leaderPartyId] === undefined) throw new Error('storage unreadable');
    return false;
  };
  /** Experience points on their way; a second try counts them once */
  const awarding = useRef<Sending<{ amounts: Record<string, number>; reason: string }> | null>(null);

  /** `again`: a reward goes out although somebody else handed it out or began to */
  const submit = async (again = false) => {
    setSubmitting(true);
    setNotice(null);
    const reason = data.reason.trim();
    let xpChanged = false;
    try {
      // Not those of the page load: the campaign may have new keys since then
      const keys = await ensureCampaignKeys(campaignId, identity);
      const last = sending.current;
      // Where the last try may have arrived the ledger tells; nothing goes out before that is clear
      if (last) await settle(last, () => lookFor(last));
      const goods: SentGoods = { direction, coins: plan.coins, items: plan.items, xp: plan.xp, reason };
      const sent = last?.state === 'stored' ? last : sendingOf(last, goods);
      sending.current = sent;
      const idOf = (holder: string) => entryIdOf(sent, holder, uuidV7);
      const goodsChanged = JSON.stringify([sent.plan.coins, sent.plan.items]) !== JSON.stringify([goods.coins, goods.items]);
      if (leaderPartyId) {
        const parts = characters
          .map((id) => ({ characterId: id, coins: plan.coins[id] ?? {}, items: plan.items[id] ?? [] }))
          .filter((part) => Object.keys(part.coins).length > 0 || part.items.length > 0);
        const went = await sendOnce(
          sent,
          () =>
            sendOnTop(
              context.response,
              (response) => recordPartyTransfer(campaignId, keys, identity, response, leaderPartyId, 'leader', parts, reason, idOf),
              () => readStorages(keys, new Map([[leaderPartyId, parts]])),
            ),
          () => lookFor(sent),
        );
        if (!went) return;
      } else {
        // Asked at every try: since the last one somebody else may have handed the reward out
        const source = sourceToBook(loot, sent.plan.direction);
        if (source) {
          const { claimLoot } = await import('../../../lib/items/lootBooking');
          const state = await claimLoot(campaignId, source, { items: loot?.items, coins: loot?.coins }, claim, again, keys, identity);
          if (state !== 'claimed') {
            setHandedOut(state);
            setSubmitting(false);
            return;
          }
        }
        if (awarding.current?.state === 'unclear') await settleAward(campaignId, keys, identity, awarding.current);
        const xp = { amounts: plan.xp, reason };
        const attempt = awarding.current?.state === 'stored' ? awarding.current : sendingOf(awarding.current, xp);
        awarding.current = attempt;
        // Everything the experience points need is read before anything is stored: all of it or nothing
        const award = await prepareAward(campaignId, keys, identity, attempt.plan.amounts, (id) => context.levels.get(id));
        xpChanged = attempt.state === 'stored' && JSON.stringify(attempt.plan) !== JSON.stringify(xp);
        if (!isStored()) {
          const drafts: ChangeDraft[] = [];
          for (const recipient of recipients) {
            const coins = plan.coins[recipient.key] ?? {};
            const items = plan.items[recipient.key] ?? [];
            if (Object.keys(coins).length === 0 && items.length === 0) continue;
            const holder = recipient.key.startsWith('party:') ? { partyId: recipient.key.slice('party:'.length) } : { characterId: recipient.key };
            drafts.push({ id: idOf(recipient.key), ...holder, coins, items, reason } as ChangeDraft);
          }
          // In the same step, so nothing is in two places
          const npcSide = await readNpcs(keys);
          if (!npcSide) return;
          for (const { npcId, coins, items } of npcSide.taken) drafts.push({ id: idOf(npcId), characterId: npcId, coins, items, reason });
          const distributionId = idOf(DISTRIBUTION);
          // Taking something away is no loot, so the fight stays open for it
          const fight = direction === 'give' ? loot?.fight : undefined;
          const taken = new Map(direction === 'take' ? drafts.flatMap((draft) => (draft.partyId ? [[draft.partyId, [negateLine(draft)]] as const] : [])) : []);
          if (fight || drafts.length > 0) {
            const went = await sendOnce(
              sent,
              async () => {
                if (fight) return recordFightLoot(campaignId, keys, identity, npcSide.response, fight, drafts, distributionId).then(() => true);
                return sendOnTop(
                  npcSide.response,
                  (response) => recordInventoryChanges(campaignId, keys, identity, response, drafts, distributionId),
                  () => readStorages(keys, taken),
                );
              },
              () => lookFor(sent),
            );
            if (!went) return;
          }
        }
        if (award) await storeAward(campaignId, keys, identity, award, attempt.plan.reason, attempt);
      }
      // The quest parts or the plundered shop are booked only now; the
      // distribution itself is saved, so a failure here only warns.
      const source = sourceToBook(loot, sent.plan.direction);
      if (source) {
        try {
          // Only loot needs the writers of quests and shops
          const { bookLoot } = await import('../../../lib/items/lootBooking');
          const { papers: moved, items, late } = await bookLoot(campaignId, source, leaving, keys, identity, props.records);
          const lacking = late ? t.questItemsLate : handedText(items, (ref) => context.labelOf({ ref, quantity: 1 }), t.questItems, lang);
          if (lacking) queueToast(lacking, 'warning');
          if (moved && moved.given.length < leaving.length) queueToast(formatMessage(moved.unsure.length > 0 ? t.papers.unsure : moved.left.length > 0 ? t.papers.left : t.papers.gone, { given: moved.given.length, total: leaving.length }), 'warning');
        } catch (err) {
          console.error('[distribution] Booking the source failed:', err);
          queueToast(err instanceof ItemsKeptError ? t.questItemsKept : source.kind === 'quest' ? t.bookingQuestFailed : t.bookingShopFailed, 'warning');
        }
      }
      if (goodsChanged) queueToast(t.goodsStored, 'warning');
      if (xpChanged) queueToast(t.xpStored, 'warning');
      if (!goodsChanged && !xpChanged) queueToast(t.done);
      window.location.assign(props.backHref);
    } catch (err) {
      console.error('[distribution] Saving failed:', err);
      const locked = lockedChest(err);
      setNotice({ tone: 'danger', message: sending.current?.state === 'unclear' ? t.unclear : err instanceof LedgerWaitsError ? `${xpWaits(err)} ${isStored() ? t.xpWaits.onlyXp : t.xpWaits.nothingYet}` : err instanceof LevelUnknownError && !isStored() ? formatMessage(t.levelUnknown, { names: new Intl.ListFormat(lang, { type: 'conjunction' }).format(props.records.filter(({ id }) => err.characterIds.includes(id)).map(withPlayer)) }) : awarding.current?.state === 'unclear' ? t.xpUnclear : isStored() ? t.xpMissing : isLootDistributed(err) ? t.lootDistributed : err instanceof InventoryError && err.message === 'owner-keys-missing' ? t.ownerKeysMissing : locked ? t[locked] : isTooLarge(err) ? dictionary.trades.tooLarge : t.failed });
      setSubmitting(false);
    }
  };

  return (
    <>
      <Wizard
        title={leaderParty ? t.leaderTitle : direction === 'take' ? t.takeTitle : t.wizardTitle}
        subtitle={data.reason.trim() || (leaderParty ? parties.nameOf(leaderParty.name) : t.wizardSubtitle)}
        aside={soFar}
        asideTitle={t.soFar}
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
      {handedOut && (
        <PaidDialog
          dictionary={dictionary}
          state={handedOut}
          from={loot?.booking?.kind ?? 'quest'}
          onStay={() => setHandedOut(null)}
          onAgain={() => {
            setHandedOut(null);
            void submit(true);
          }}
        />
      )}
    </>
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

/** Says whose entries don't open yet, wait for a DM or never will, and lets the member go on where that would stop them */
function UnreadNotice({ t, lang, holders, states, lockedText, accepted, onAccept }: UnreadNoticeProps) {
  const list = new Intl.ListFormat(lang, { type: 'conjunction' });
  return (
    <div className="mb-6" data-unread-notice data-open-choice={lockedText && !accepted ? 'true' : undefined}>
      <Alert tone="warning">
        <div className="space-y-2">
          {(['waiting', 'unconfirmed', 'damaged'] as const).map((state) => {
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

export default withRules(DistributionWizard);
