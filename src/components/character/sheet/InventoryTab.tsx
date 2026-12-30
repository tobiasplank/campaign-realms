/**
 * "Inventory" tab in two parts.
 *
 * - Coins: one currency at a time (picker) and exchanging coins.
 * - Trades: open offers and negotiations right away, and a button that starts
 *   a trade or gift (TradeDialog).
 * - Equipment: the paper doll (worn items, drag and drop, consumables on the
 *   portrait) above the items as cards with search, filters and sorts.
 *
 * In a campaign, gold and items DM roles gave or took (inventory ledger,
 * phase P2c) are added to the starting equipment. DM roles change coins and
 * add items right here (DmInventoryDialog).
 */
import { durabilityOf } from '../../../lib/rules/srd521/durability';
import { useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import ActionMenu from '../../base/ActionMenu';
import Button from '../../base/Button';
import DetailDrawer from '../../base/DetailDrawer';
import { AiStageTag } from '../../campaign/assistant/AiTag';
import Dialog from '../../base/Dialog';
import { later } from '../../base/Later';
import { uuidV7 } from '../../../lib/crypto/campaignContent';
import Icon from '../../base/Icon';
import RulesText from '../../base/RulesText';
import SearchField from '../../base/SearchField';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/aiMark';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/supplies';
import '../../../i18n/parts/items';
import '../../../i18n/parts/vocabulary';
import '../../../i18n/parts/wearers';
import '../../../i18n/parts/trades';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import type { CharacterSheet } from '../../../lib/rules/srd521/types';
import { formatMessage } from '../../../lib/ui/format';
import { ATTUNEMENT_MAX, nextDose } from '../../../lib/play/state';
import { canTakeBack, type TakeBack } from './takeBack';
import type { ToggleCondition } from '../../../lib/play/conditions';
import { localDice } from '../../../lib/play/dice';
import { averageOfDice } from '../../../lib/rules/srd521/monsters';
import { applyInventoryChanges, copperToCoins, itemKey, type HeldItem, type TransferLine } from '../../../lib/campaign/inventory';
import { isAlreadyDecided } from '../../../lib/campaign/inventoryStore';
import { useItemCareContext } from '../useItemCare';
import RepairDrawer from './RepairDrawer';
import { itemFacts } from './itemFacts';
import RarityName from './RarityName';
import ConditionSetPanel from './ConditionSetPanel';
import { defaultCurrencyBook } from '../../../lib/campaign/currency';
import { ExchangeForm } from '../../campaign/currency/CoinPurse';
import { itemsText } from '../../campaign/distribution/shared';
import { openItemRequests } from '../../../lib/campaign/itemRequests';
import type { TextItem } from '../../../lib/campaign/textReplace';
import { formatPurse } from '../../campaign/currency/labels';
import { ChosenCoins, CurrencyMenu, useCurrencyChoice } from '../../campaign/currency/PurseView';
import Tag from '../../base/Tag';
import { showToast, showUndoToast } from '../../../lib/ui/toast';
import type { InventoryLedgerView } from '../useInventoryLedger';
import SrdAvatar from '../../base/SrdAvatar';
import { entryImage } from '../../../lib/srd/entryImage';
import { KIND_ICONS } from './itemIcons';
import { useWearerCheck } from '../wearer';
import type { RulesLabels } from '../labels';
import type { Roller } from '../../play/useRoller';
import SearchAlias from './SearchAlias';
import { searchId, useSearchFilter } from './searchContext';
import { activeStages, conditionLevel, stageName } from '../../../lib/items/conditions';
import { defaultConditionOf } from '../../../lib/items/carried';
import type { ItemFilter } from '../../../lib/campaign/offerPicker';
import { cardKind, cardRarity } from '../../../lib/items/cards';
import { weaponAttacks } from '../../../lib/play/attacks';
import { equip, unequip, assumedEquipped, consumeOf, curesOf, dosesOf, EQUIPMENT_SLOTS, handednessOf, healingOf, isConsumable, refuel, setFuel, wornFromLines, type DraggedLine, type EquipmentSlot, type Equipped, type WornItem } from '../../../lib/play/equipment';
import { slotFor } from '../../../lib/play/slotFor';
import { assignPack, containersOf, isContainer, packedCount, packItem, packsNow, packWeight, renamePack, unpackItem, type Packs } from '../../../lib/play/packs';
import { readDragged, useOfferToPortrait } from '../../play/itemDrag';
import PacksPanel from './PacksPanel';
import NeedsBars, { FillSlider } from './NeedsBars';
import { carriedWeight, carryingCapacity, COINS_PER_POUND, dailyNeeds, itemLength, itemWeight, liquidOf, PINTS_PER_GALLON, POUNDS_PER_PINT, waterIn } from '../../../lib/items/load';
import { drink, eat, EMPTY_SUSTENANCE, type Sustenance } from '../../../lib/play/sustenance';
import { itemCategory, itemUse } from '../../../lib/items/use';
import type { InventoryLedgerView as LedgerView } from '../useInventoryLedger';
import PaperDoll from './PaperDoll';
import WearerNotice from './WearerNotice';
import ItemCards, { type ItemCard } from './ItemCards';
import TradeDialog, { TradeList } from '../trades/TradeDialog';
import DmInventoryDialog from './DmInventoryDialog';
import { SheetPapersContext } from '../../documents/SheetPapers';
import type { TextItemView } from './TextItems';
import { formatMeasure } from '../../../lib/ui/units';
import { StatCapsule } from '../../play/Vitals';
import '../../../styles/play.css';
import '../../../styles/sheet.css';

// Loaded with the first text item someone opens or writes down
const TextItems = later(() => import('./TextItems'));
const SheetDocuments = later(() => import('../../documents/SheetDocuments'), { start: 'seen' });
// Loaded once a text item was replaced
// Loaded with the first request for an item
const ItemNotices = later(() => import('./ItemNotices'));
const WaitingRequests = later(() => import('./WaitingRequests'));
const AskDialog = later(() => import('./AskDialog'));

interface InventoryTabProps {
  sheet: CharacterSheet;
  content: RulesContent;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  lang: string;
  /** Changes from the campaign's inventory ledger; null outside a campaign or while loading */
  ledger?: InventoryLedgerView | null;
  /** The portrait in the middle of the paper doll */
  portrait?: ReactNode;
  /** Worn items from the play state; absent where the sheet isn't played (no paper doll) */
  equipment?: {
    equipped: Equipped | undefined;
    /** Like `onLife`, it answers how to take the change back */
    onChange: (next: Equipped) => TakeBack;
    onHeal: (amount: number) => void;
    packs: Packs | undefined;
    onPacks: (next: Packs) => void;
    sustenance: Sustenance | undefined;
    liquids: Record<string, number> | undefined;
    /** Hours of fuel in light sources that are not worn, by item */
    stowedFuel: Record<string, number> | undefined;
    /** Doses left in opened items that hold several (Restorative Ointment) */
    doses: Record<string, number> | undefined;
    exhaustion: number;
    /** Changes food and water, liquids and Exhaustion together */
    /** `fuel`: hours left in a light source that is not in a slot (`setStowedFuel`) */
    /** `doses`: doses left in an opened item (`setDoses`), `cures` conditions a use ended, `heal` hit points it gave: one change, so nothing overwrites another */
    onLife: (patch: { sustenance?: Sustenance; liquids?: Record<string, number>; exhaustion?: number; equipped?: Equipped; packs?: Packs; fuel?: { ref: string; hours: number }; doses?: { ref: string; left: number }; cures?: readonly ToggleCondition[]; heal?: number }) => TakeBack;
    /** Magic items the character is attuned to (`setAttuned`) */
    attuned: readonly string[];
    onAttune: (ref: string, attuned: boolean) => void;
  };
  roller?: Roller;
  /** Companions that can carry a pack */
  companions?: readonly { id: string; name: string }[];
}

export default function InventoryTab({ sheet, content, labels, dictionary, lang, ledger = null, portrait, equipment, roller, companions = [] }: InventoryTabProps) {
  const t = dictionary.characters.sheet;
  const papers = useContext(SheetPapersContext);
  const e = dictionary.characters.equipment;
  const tr = dictionary.trades;
  const c = dictionary.itemConditions;
  const w = dictionary.wearers.sheet;
  const wearers = useWearerCheck(dictionary);
  // Details of any item: a card, a pack line or a slot (then with "Change" and "Take off")
  const [detail, setDetail] = useState<{ ref: string; condition?: string; slot?: EquipmentSlot } | null>(null);
  const setDetailRef = (ref: string, condition?: string, slot?: EquipmentSlot) => setDetail({ ref, ...(condition ? { condition } : {}), ...(slot ? { slot } : {}) });
  const close = useCallback(() => setDetail(null), []);
  const detailRef = detail?.ref ?? null;
  const item = detailRef ? content.get('item', detailRef) : null;
  const [choosing, setChoosing] = useState<EquipmentSlot | null>(null);
  const book = ledger?.book ?? defaultCurrencyBook();
  // With item conditions on, lines carry their stage and split by it
  const stages = activeStages(ledger?.conditions);
  // Damaged (below the default stage), nicked (uses worn off in its stage) or repairable right now
  const needsRepair = (ref: string, condition: string) => {
    if (!care) return false;
    const durability = care.durability(ref, condition);
    return (
      ['worn', 'unusable'].includes(conditionLevel(stages, condition)?.kind ?? '') ||
      (!!durability && durability.stageLeft < durability.stageTotal) ||
      care.optionsFor(ref, condition).length > 0
    );
  };
  // Condition ring on a card: items that wear (weapons, armor) and any item off the default stage
  const ringOf = (ref: string, condition: string | undefined) => {
    const durability = care?.durability(ref, condition) ?? null;
    const level = stages.length > 0 ? conditionLevel(stages, condition, durability && { left: durability.stageLeft, total: durability.stageTotal }) : null;
    const item = itemOf(ref);
    return level && (level.kind !== 'full' || (item && durabilityOf(ref, item.data))) ? level : null;
  };
  const withStages = stages.length > 0;
  const defaultCondition = defaultConditionOf(ledger?.conditions);
  const conditionName = (id: string | undefined) => {
    const stage = id ? stages.find((entry) => entry.id === id) : undefined;
    return stage ? stageName(stage, dictionary.itemConditions.stages) : null;
  };
  const skipped = new Set<string>();
  const { items, coins } = applyInventoryChanges(sheet.equipment, ledger?.changes ?? [], book, defaultCondition, skipped);
  const hasCoins = Object.keys(coins).length > 0;
  const currency = useCurrencyChoice(coins, book);
  // Search ids belong to the lines of the starting equipment; lines from the ledger have none
  const baseIndex = new Map(sheet.equipment.items.map((entry, index) => [entry.item, index]));
  const visible = useSearchFilter();
  const [deciding, setDeciding] = useState<string | null>(null);
  // The trade dialog: closed, starting a new offer, or at an open negotiation
  const [trading, setTrading] = useState<{ startNew?: boolean; tradeId?: string; give?: HeldItem } | null>(null);
  // Text items (plan 06): the details of one, or the form for a new or changed one
  const [textView, setTextView] = useState<TextItemView | null>(null);
  // Asking for an item: a new one, or in place of a text item
  const [asking, setAsking] = useState<{ from: TextItem | null } | null>(null);
  const requests = useMemo(() => openItemRequests(ledger?.requestEntries ?? []), [ledger?.requestEntries]);
  const [exchanging, setExchanging] = useState(false);
  const [dmEditing, setDmEditing] = useState(false);
  const [dragging, setDragging] = useState<DraggedLine | null>(null);
  const [usingOpen, setUsingOpen] = useState(false);
  const care = useItemCareContext();
  const [repairing, setRepairing] = useState<{ ref: string; condition: string } | null>(null);
  const closeRepair = useCallback(() => setRepairing(null), []);
  const labelWithCondition = (entry: HeldItem) => {
    const base = 'ref' in entry ? labels.entry('item', entry.ref) : entry.name;
    const stage = conditionName(entry.condition);
    return stage ? `${base} (${stage})` : base;
  };
  // What open offers give away is set aside: forms offer only the rest
  const available = applyInventoryChanges(sheet.equipment, [...(ledger?.changes ?? []), ...(ledger?.reserved ?? [])], book, defaultCondition);
  const itemLabel = (entry: HeldItem) => ('ref' in entry ? labels.entry('item', entry.ref) : entry.name);
  const lineText = (line: TransferLine) =>
    [formatPurse(line.coins, book, dictionary.currencies, lang), itemsText(line.items, itemLabel, lang)].filter(Boolean).join(', ') || tr.nothing;
  const itemOf = useCallback((ref: string) => content.get('item', ref), [content]);
  const categoryOf = (entry: HeldItem): Exclude<ItemFilter, 'all'> => {
    if (!('ref' in entry)) return 'gear';
    const category = itemCategory(itemOf(entry.ref));
    return category === 'weapon' || category === 'armor' || category === 'tool' ? category : 'gear';
  };

  // Worn items the character still carries; until a slot is used, what Armor Class assumes
  const carriedLines = useMemo(
    () => items.flatMap((entry) => ('ref' in entry ? [{ item: entry.ref, quantity: entry.quantity, ...(entry.condition ? { condition: entry.condition } : {}) }] : [])),
    [items],
  );
  const worn = useMemo(
    () => (equipment?.equipped ? wornFromLines(equipment.equipped, carriedLines, withStages) : assumedEquipped(sheet)),
    [equipment?.equipped, carriedLines, withStages, sheet],
  );
  const wornSlotOf = (ref: string, condition: string | undefined) =>
    EQUIPMENT_SLOTS.find((slot) => worn[slot]?.ref === ref && (!withStages || (worn[slot]?.condition ?? null) === (condition ?? null))) ?? null;
  const wornLabel = (line: WornItem) => {
    const stage = conditionName(line.condition);
    return stage ? `${labels.entry('item', line.ref)} (${stage})` : labels.entry('item', line.ref);
  };

  // Packs: containers the character holds and what sits in them; packed items leave the card list
  const containers = useMemo(() => containersOf(items.flatMap((entry) => ('ref' in entry ? [entry] : [])), itemOf), [items, itemOf]);
  const heldOfLine = useCallback(
    (line: { ref: string; condition?: string }) => items.find((entry) => 'ref' in entry && entry.ref === line.ref && (entry.condition ?? null) === (line.condition ?? null))?.quantity ?? 0,
    [items],
  );
  const packs = useMemo(() => packsNow(equipment?.packs, containers, heldOfLine), [equipment?.packs, containers, heldOfLine]);
  const savePacks = (next: Packs) => equipment?.onPacks(packsNow(next, containers, heldOfLine));
  const pack = (key: string, line: DraggedLine) => {
    const held = heldOfLine(line);
    // From another pack: everything of it there; from a slot: that one; loose: every loose one
    const quantity = line.from
      ? (packs[line.from]?.items.find((entry) => entry.ref === line.ref && (entry.condition ?? null) === (line.condition ?? null))?.quantity ?? 0)
      : line.fromSlot
        ? 1
        : held - packedCount(packs, line) - EQUIPMENT_SLOTS.filter((slot) => worn[slot]?.ref === line.ref && (worn[slot]?.condition ?? null) === (line.condition ?? null)).length;
    if (quantity <= 0) return;
    let next = line.from ? unpackItem(packs, line.from, line, quantity) : packs;
    next = packItem(next, key, line, quantity, held);
    // From a slot it comes off too, in the same update
    if (line.fromSlot && equipment) equipment.onLife({ equipped: unequip(worn, line.fromSlot), packs: packsNow(next, containers, heldOfLine) });
    else savePacks(next);
  };
  /** How many of a line are not worn (in a pack or loose) */
  const looseOf = (line: { ref: string; condition?: string }) => heldOfLine(line) - EQUIPMENT_SLOTS.filter((slot) => worn[slot]?.ref === line.ref && (worn[slot]?.condition ?? null) === (line.condition ?? null)).length;
  /** Puts on what `next` says; answers how to take it back */
  const wear = (next: Equipped): TakeBack | undefined => {
    if (!equipment) return undefined;
    // Something put on that sits in a pack comes out of it (the dragged-from pack first), in the same update
    let nextPacks = packs;
    for (const slot of EQUIPMENT_SLOTS) {
      const line = next[slot];
      if (!line || (worn[slot]?.ref === line.ref && (worn[slot]?.condition ?? null) === (line.condition ?? null))) continue;
      const wornCount = EQUIPMENT_SLOTS.filter((other) => next[other]?.ref === line.ref && (next[other]?.condition ?? null) === (line.condition ?? null)).length;
      const short = wornCount - (heldOfLine(line) - packedCount(nextPacks, line));
      if (short <= 0) continue;
      const keys = [...(dragging?.from ? [dragging.from] : []), ...Object.keys(nextPacks)];
      const key = keys.find((candidate) => nextPacks[candidate]?.items.some((item) => item.ref === line.ref && (item.condition ?? null) === (line.condition ?? null)));
      if (key) nextPacks = unpackItem(nextPacks, key, line, short);
    }
    return nextPacks !== packs ? equipment.onLife({ equipped: next, packs: packsNow(nextPacks, containers, heldOfLine) }) : equipment.onChange(next);
  };
  const [looseOver, setLooseOver] = useState(false);

  // Weight: everything held plus coins, minus what companions carry in packs
  const companionPacked = (line: { ref: string; condition?: string }) =>
    Object.values(packs)
      .filter((entry) => entry.companion)
      .reduce((sum, entry) => sum + entry.items.filter((item) => item.ref === line.ref && (item.condition ?? null) === (line.condition ?? null)).reduce((count, item) => count + item.quantity, 0), 0);
  const coinCount = Object.values(coins).reduce((sum, count) => sum + Math.max(0, count), 0);
  const weightLines = items.flatMap((entry) => ('ref' in entry ? [{ ref: entry.ref, quantity: Math.max(0, entry.quantity - companionPacked(entry)) }] : []));
  const weight = carriedWeight(weightLines, itemOf, coinCount, equipment?.liquids);
  const capacity = carryingCapacity(sheet.abilities.str.score, sheet.size);
  const needs = dailyNeeds(sheet.size);
  const lineWeight = (line: TransferLine) => line.items.reduce((sum, item) => sum + ('ref' in item ? itemWeight(itemOf(item.ref)) * item.quantity : 0), 0) + Object.values(line.coins).reduce((sum, count) => sum + count, 0) / COINS_PER_POUND;
  // Taking more than the carrying capacity allows is refused (SRD: a creature can't carry more)
  const tooHeavy = (gain: number) => gain > 0 && weight + gain > capacity;
  const refuseHeavy = () => showToast(formatMessage(dictionary.needs.refused, { capacity: formatMeasure(capacity, 'pound', lang) }), 'warning');
  const guardedLedger: LedgerView | null = ledger
    ? {
        ...ledger,
        decideTrade: async (distributionId, decision) => {
          const trade = ledger.trades.find((entry) => entry.distributionId === distributionId);
          if (decision === 'applied' && trade && !trade.outgoing && tooHeavy(lineWeight(trade.gets) - lineWeight(trade.gives))) {
            refuseHeavy();
            return false;
          }
          return ledger.decideTrade(distributionId, decision);
        },
        confirmTrade: async (tradeId, confirmed) => {
          const negotiation = ledger.negotiations.find((entry) => entry.trade.id === tradeId);
          if (confirmed && negotiation?.theirs && negotiation.mine && tooHeavy(lineWeight(negotiation.theirs) - lineWeight(negotiation.mine))) {
            refuseHeavy();
            return 'open';
          }
          return ledger.confirmTrade(tradeId, confirmed);
        },
      }
    : null;

  const number = new Intl.NumberFormat(lang, { maximumFractionDigits: 2 });
  // Rope by length, liquids by pints, everything with its weight
  const amountText = (ref: string, quantity: number, rules: Parameters<typeof itemWeight>[0]): string => {
    const parts: string[] = [];
    const length = itemLength(rules);
    if (length) parts.push(formatMeasure(length * quantity, 'foot', lang));
    const liquid = liquidOf(rules);
    if (liquid?.capacity) parts.push(formatMessage(e.liquidFill, { pints: formatMeasure(waterIn(ref, quantity, liquid.capacity, equipment?.liquids), 'pint', lang), capacity: formatMeasure(liquid.capacity * quantity, 'pint', lang) }));
    else if (liquid?.contains) parts.push(formatMeasure(liquid.contains * quantity, 'pint', lang));
    const water = liquid?.capacity ? waterIn(ref, quantity, liquid.capacity, equipment?.liquids) * POUNDS_PER_PINT : 0;
    parts.push(formatMeasure(itemWeight(rules) * quantity + water, 'pound', lang));
    return parts.join(' · ');
  };

  // Attunement is tracked only where the sheet is played; null for items that need none
  const attunedOf = (ref: string): boolean | null => (equipment && content.get('item', ref)?.data.magic?.attunement ? equipment.attuned.includes(ref) : null);

  const cards = items.flatMap((entry): ItemCard[] => {
    if (!('ref' in entry)) {
      return [
        { key: itemKey(entry), name: entry.name, quantity: entry.quantity, amount: null, kind: 'text', rarity: 'mundane', weight: 0, value: 0, worn: false, line: null, handed: null, condition: null, unusable: false, wornIn: null, canRepair: false },
      ];
    }
    const index = baseIndex.get(entry.ref);
    if (index !== undefined && !visible(searchId.item(index))) return [];
    const rules = content.get('item', entry.ref);
    const slot = wornSlotOf(entry.ref, entry.condition);
    // Containers show as packs (unless worn, like a Pouch on the belt); packed items inside them
    if (equipment && isContainer(entry.ref, itemOf) && !slot) return [];
    // Worn items sit in their slot, packed ones in their pack: the card shows only the rest (two Daggers, one worn: one card)
    const wornCount = equipment ? EQUIPMENT_SLOTS.filter((other) => worn[other]?.ref === entry.ref && (worn[other]?.condition ?? null) === (entry.condition ?? null)).length : 0;
    const loose = equipment ? entry.quantity - packedCount(packs, entry) - wornCount : entry.quantity;
    if (loose <= 0) return [];
    return [
      {
        key: `ref:${entry.ref}|${entry.condition ?? ''}`,
        name: labels.entry('item', entry.ref),
        quantity: loose,
        kind: cardKind(entry.ref, rules?.data),
        image: entryImage(rules),
        rarity: cardRarity(rules?.data),
        weight: itemWeight(rules),
        value: rules?.data.cost ?? 0,
        // With the paper doll, worn ones are in their slot and the card holds only the rest
        worn: !equipment && slot !== null,
        line: { ref: entry.ref, ...(entry.condition ? { condition: entry.condition } : {}) },
        handed: handednessOf(rules),
        condition: conditionName(entry.condition),
        unusable: stages.find((stage) => stage.id === entry.condition)?.unusable ?? false,
        level: ringOf(entry.ref, entry.condition),
        wornIn: slot && !equipment ? e.slots[slot] : null,
        amount: amountText(entry.ref, loose, rules),
        measured: itemLength(rules) !== null,
        // Damaged items (below the default stage) always offer it: the drawer says what is missing
        canRepair: !!care && !!entry.condition && needsRepair(entry.ref, entry.condition),
        durability: care?.durability(entry.ref, entry.condition) ?? null,
        attuned: attunedOf(entry.ref),
        alias: index !== undefined ? <SearchAlias id={searchId.item(index)} /> : undefined,
      },
    ];
  });

  const canTrade = ledger !== null && (ledger.partners.length > 0 || ledger.parties.length > 0 || ledger.trades.length > 0 || ledger.negotiations.length > 0);

  // Using up a consumable: one fewer in a campaign; a healing potion rolls and heals
  const consumables = items.filter((entry): entry is HeldItem & { ref: string } => 'ref' in entry && isConsumable(itemOf(entry.ref)));
  const takeOne = async (line: WornItem): Promise<string | null> => (ledger ? ledger.use([{ ref: line.ref, quantity: 1, ...(line.condition ? { condition: line.condition } : {}) }]) : null);
  /** Undo for a toast: takes the ledger entry back, and what the action changed on the play state */
  const undoWith = (entryId: string | null, takeBack?: TakeBack) => async () => {
    // First whether it can be taken back at all, so the item doesn't return alone
    const restore = await takeBack?.();
    if (entryId && ledger) await ledger.undo(entryId);
    restore?.();
  };
  /** Says what was used; with "Undo" where that brings all of it back. `took`: an item left the inventory */
  const showUsed = (message: string, took: boolean, entryId: string | null, takeBack?: TakeBack, asked = false) => {
    if (canTakeBack({ booked: took && ledger !== null, entryId, asked })) showUndoToast(message, undoWith(entryId, takeBack));
    else showToast(message);
  };
  // The owner takes items away (lost, sold off the books, used up in play): an own entry of kind `use`
  const removeItems = async (card: { line: WornItem | null; key: string; name: string }, count: number) => {
    if (!ledger || count <= 0) return;
    const { line } = card;
    const text = line ? null : items.find((entry) => itemKey(entry) === card.key);
    if (!line && !text) return;
    try {
      const id = await ledger.use([line ? { ref: line.ref, quantity: count, ...(line.condition ? { condition: line.condition } : {}) } : { ...text!, quantity: count }]);
      const done = formatMessage(e.removed, { count, item: card.name });
      // A DM role's entry can't be taken back from the toast
      if (id) showUndoToast(done, undoWith(id));
      else showToast(done);
    } catch (err) {
      console.warn('[inventory] Removing items failed:', err);
      showToast(e.removeFailed, 'danger');
    }
  };
  /** What is worn and eaten once the server has answered: another device may have changed it meanwhile */
  const live = useRef({ equipment, worn });
  live.current = { equipment, worn };
  // "Equip" in the details: the first free slot it fits; its place is taken where none is free
  const equipFrom = (line: WornItem) => {
    const slot = slotFor(itemOf(line.ref), worn, itemOf);
    if (!slot) return;
    const takeBack = wear(equip(worn, slot, line, heldOfLine(line), itemOf));
    if (takeBack) showUndoToast(formatMessage(w.equipped, { item: wornLabel(line) }), undoWith(null, takeBack));
  };
  const consumeItem = async (line: WornItem) => {
    const name = labels.entry('item', line.ref);
    const item = itemOf(line.ref);
    const verb = consumeOf(item)?.verb ?? 'apply';
    let takeBack: TakeBack | undefined;
    try {
      // Items with several doses (Restorative Ointment) are used up only with their last dose
      const doses = equipment ? dosesOf(item) : null;
      let dose: { left: number; usedUp: boolean } | null = null;
      if (doses && equipment) {
        const opened = equipment.doses?.[line.ref];
        // A fresh one rolls its doses; a roll asked of the owner's browser counts as the average
        const fresh = opened === undefined ? (roller?.formula('dice', formatMessage(e.dosesRoll, { item: name }), doses)?.total ?? averageOfDice(doses) ?? 1) : 1;
        dose = nextDose(opened, fresh);
      }
      const took = !dose || dose.usedUp;
      const id = took ? await takeOne(line) : null;
      const patch: Parameters<NonNullable<typeof equipment>['onLife']>[0] = {};
      const nourish = itemUse(item).nourish;
      if (equipment && nourish) {
        let next = live.current.equipment?.sustenance;
        if (nourish.food) next = eat(next, nourish.food);
        if (nourish.water) next = drink(next, nourish.water);
        if (next) patch.sustenance = next;
      }
      if (dose) patch.doses = { ref: line.ref, left: dose.left };
      if (curesOf(item).length > 0) patch.cures = curesOf(item);
      const formula = healingOf(item);
      const asked = !!formula && !!equipment && roller?.asks === true;
      if (formula && roller && equipment) {
        // Asked of the owner when a DM role uses it: their browser heals after rolling
        const entry = roller.formula('dice', formatMessage(e.healingRoll, { item: name }), formula, { then: 'heal' });
        if (entry) patch.heal = entry.total;
      }
      if (equipment && Object.keys(patch).length > 0) takeBack = equipment.onLife(patch);
      showUsed(dose && !dose.usedUp ? formatMessage(e.usedDose, { item: name, count: dose.left }) : formatMessage(e.usedVerb[verb], { item: name }), took, id, takeBack, asked);
    } catch (err) {
      console.error('[inventory] Using an item failed:', err);
      showToast(e.useFailed, 'danger');
    }
  };
  // The portrait in the sheet's head takes consumables as well
  useOfferToPortrait(dragging && equipment ? isConsumable(itemOf(dragging.ref)) : null, (line) => {
    setDragging(null);
    void consumeItem(line);
  });
  // Water containers: drink a pint (an eighth of a gallon), or fill them up again
  const waterContainers = items.flatMap((entry) => {
    if (!('ref' in entry)) return [];
    const capacity = liquidOf(itemOf(entry.ref))?.capacity;
    return capacity && itemUse(itemOf(entry.ref)).category !== 'consumable' ? [{ ref: entry.ref, held: entry.quantity, capacity }] : [];
  });
  const merged = new Map<string, { ref: string; held: number; capacity: number }>();
  for (const entry of waterContainers) merged.set(entry.ref, { ...entry, held: (merged.get(entry.ref)?.held ?? 0) + entry.held });
  const waters = [...merged.values()].map((entry) => ({ ...entry, pints: waterIn(entry.ref, entry.held, entry.capacity, equipment?.liquids), full: entry.held * entry.capacity }));
  const drinkWater = (ref: string) => {
    const water = waters.find((entry) => entry.ref === ref);
    if (!equipment || !water || water.pints <= 0) return;
    const pints = Math.min(1, water.pints);
    const takeBack = equipment.onLife({ liquids: { ...(equipment.liquids ?? {}), [ref]: water.pints - pints }, sustenance: drink(equipment.sustenance, pints / PINTS_PER_GALLON) });
    showUndoToast(formatMessage(e.drankWater, { pints: formatMeasure(pints, 'pint', lang), item: labels.entry('item', ref) }), undoWith(null, takeBack));
  };
  const fillWater = (ref: string) => {
    if (!equipment) return;
    const { [ref]: _filled, ...rest } = equipment.liquids ?? {};
    const takeBack = equipment.onLife({ liquids: rest });
    showUndoToast(formatMessage(e.filledWater, { item: labels.entry('item', ref) }), undoWith(null, takeBack));
  };
  // Oil poured into the lamp or lantern in a slot: one flask fewer, fuel full
  const refuelSlot = async (slot: EquipmentSlot, fuel: WornItem) => {
    if (!equipment) return;
    const lamp = worn[slot];
    try {
      const id = await takeOne(fuel);
      const takeBack = live.current.equipment?.onChange(refuel(live.current.worn, slot, itemOf));
      if (lamp) showUsed(formatMessage(e.refueled, { item: labels.entry('item', lamp.ref), fuel: labels.entry('item', fuel.ref) }), true, id, takeBack);
    } catch (err) {
      console.error('[inventory] Refuelling failed:', err);
      showToast(e.useFailed, 'danger');
    }
  };

  // Facts at the top of the item details: kind, grip, slots, use, weight, length, liquid, price
  /** How full the item is, for the details: water in vessels, fuel in a lamp (worn or stowed), load in a pack; settable where it is tracked */
  const fillOf = (ref: string, slot: EquipmentSlot | undefined, rules: NonNullable<typeof item>): { label: string; value: number; max: number; text: (value: number) => string; onSet?: (value: number) => void } | null => {
    const use = itemUse(rules);
    const water = waters.find((entry) => entry.ref === ref);
    if (water && water.full > 0)
      return {
        label: e.fill.water,
        value: water.pints,
        max: water.full,
        text: (pints) => formatMessage(e.liquidFill, { pints: formatMeasure(pints, 'pint', lang), capacity: formatMeasure(water.full, 'pint', lang) }),
        onSet: equipment ? (pints) => equipment.onLife({ liquids: { ...(equipment.liquids ?? {}), [ref]: pints } }) : undefined,
      };
    if (use.light?.fuel) {
      const hours = use.light.hours;
      const text = (fuel: number) => formatMessage(e.fill.fuelText, { hours: number.format(fuel), max: number.format(hours) });
      const where = slot && worn[slot]?.ref === ref ? slot : EQUIPMENT_SLOTS.find((other) => worn[other]?.ref === ref);
      if (where) return { label: e.fill.fuel, value: worn[where]?.fuel ?? 0, max: hours, text, onSet: equipment ? (fuel) => equipment.onChange(setFuel(worn, where, fuel)) : undefined };
      // Not worn: the hours it kept when it was put away
      return {
        label: e.fill.fuel,
        value: equipment?.stowedFuel?.[ref] ?? 0,
        max: hours,
        text,
        onSet: equipment ? (fuel) => equipment.onLife({ fuel: { ref, hours: fuel } }) : undefined,
      };
    }
    if (use.container) {
      const keys = Object.keys(packs).filter((key) => key.startsWith(`${ref}#`));
      if (keys.length === 0) return null;
      const load = keys.reduce((sum, key) => sum + packWeight(packs[key], itemOf, equipment?.liquids), 0);
      const max = use.container.capacity * keys.length;
      return { label: e.fill.load, value: load, max, text: (weight) => formatMessage(e.fill.loadText, { weight: formatMeasure(weight, 'pound', lang), max: formatMeasure(max, 'pound', lang) }) };
    }
    return null;
  };

  const factsOf = (ref: string, condition: string | undefined, rules: NonNullable<typeof item>): [string, string][] => {
    const held = heldOfLine({ ref, ...(condition ? { condition } : {}) });
    const attack = rules.data.weapon ? weaponAttacks(sheet, content).find((entry) => entry.ref === ref && (entry.condition ?? null) === (condition ?? null)) : undefined;
    return itemFacts(rules, { held: held > 0 ? amountText(ref, held, rules) : null, condition: conditionName(condition), durability: care?.durability(ref, condition)?.stageTotal, attack, labels, book, dictionary, lang });
  };

  const detailImage = entryImage(item);

  // Below the worn equipment; where nothing is worn (NPCs without values, someone looking only) above the items
  const ledgerNotes = ledger && (
    <>
      {ledger.changes.length > 0 && (
        <p className="flex items-center gap-1.5 text-2xs text-fg-muted">
          <Icon name="package" />
          {formatMessage(t.campaignInventoryChanges, { count: ledger.changes.length })}
        </p>
      )}
      {ledger.unreadable > 0 && <p className="text-2xs text-warning">{formatMessage(t.campaignInventoryUnreadable, { count: ledger.unreadable })}</p>}
    </>
  );

  return (
    <section className="realm-inventory space-y-6">
      {ledger && (ledger.replacedAt.size > 0 || ledger.requestEntries.length > requests.length) && (
        <ItemNotices ledger={ledger} skipped={skipped} book={book} labelOf={(entry) => ('ref' in entry && !itemOf(entry.ref) ? null : itemLabel(entry))} dictionary={dictionary} lang={lang} />
      )}
      {/* Equipment and items: beside each other where the tab is wide enough, so items can be dragged onto the slots without scrolling the page; the item list then scrolls inside its card, which is as high as the equipment */}
      <div className="realm-inventory-main">
      {equipment && (
        <div className="realm-frame realm-surface realm-inventory-card realm-inventory-equipment space-y-4" data-drawing="3">
          <h3 className="font-serif text-lg font-bold text-heading">{t.equipment}</h3>
          <PaperDoll
            blocked={(line) => stages.find((stage) => stage.id === line.condition)?.unusable ?? false}
            equipped={worn}
            onChange={wear}
            lock={(line) => wearers.lock(itemOf(line.ref))}
            items={items}
            itemOf={itemOf}
            labelOf={wornLabel}
            portrait={portrait}
            dictionary={dictionary}
            dragging={dragging}
            onDragEnd={() => setDragging(null)}
            onPortrait={(dropped) => (dropped ? void consumeItem(dropped) : setUsingOpen(true))}
            onRefuel={(slot, fuel) => void refuelSlot(slot, fuel)}
            onDetails={(slot, line) => setDetailRef(line.ref, line.condition, slot)}
            choosing={choosing}
            onChoose={setChoosing}
            onDragStart={setDragging}
            attunedRefs={equipment.attuned}
            aside={
              <>
                <StatCapsule icon="shield" value={String(sheet.armorClass.value)} label={t.armorClass} />
                <div className="realm-capsule">
                  <span className="realm-capsule__icon" aria-hidden="true">
                    <Icon name="sparkles" />
                  </span>
                  <span className="min-w-0">
                    <span className="realm-attune-marks" aria-hidden="true">
                      {[0, 1, 2].map((index) => (
                        <span key={index} data-on={index < equipment.attuned.length || undefined} />
                      ))}
                    </span>
                    <span className="realm-capsule__label">{formatMessage(e.attunement.short, { count: equipment.attuned.length, max: 3 })}</span>
                  </span>
                </div>
                <StatCapsule icon="weight" value={formatMeasure(weight, 'pound', lang, 1)} label={e.carried} />
                {items.length > 0 && <p className="text-2xs text-fg-muted">{e.dragHint}</p>}
              </>
            }
          />
          {ledgerNotes}
        </div>
      )}

      <div className="realm-frame realm-surface realm-inventory-card realm-inventory-items space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-serif text-lg font-bold text-heading">{e.itemsHeading}</h3>
          <div className="flex flex-wrap gap-2">
            {ledger?.askItem ? (
              <ActionMenu
                label={e.textItems.menu}
                trigger={{ icon: 'chevron-down', leading: 'plus', className: 'realm-btn realm-btn--secondary realm-btn--sm', text: e.textItems.menu }}
                items={[
                  ...(ledger.writeText ? [{ id: 'text', label: e.textItems.add, hint: e.textItems.addHint, icon: 'pencil' as const, onSelect: () => setTextView({ kind: 'form', line: null, changeId: uuidV7() }) }] : []),
                  { id: 'ask', label: e.textItems.ask, hint: e.textItems.askHint, icon: 'heart-handshake' as const, onSelect: () => setAsking({ from: null }) },
                ]}
              />
            ) : (
              ledger?.writeText && (
                <Button variant="secondary" size="sm" icon="plus" aria-haspopup="dialog" onClick={() => setTextView({ kind: 'form', line: null, changeId: uuidV7() })}>
                  {e.textItems.add}
                </Button>
              )
            )}
            {ledger?.dmChange && (
              <Button variant="secondary" size="sm" icon="pencil" aria-haspopup="dialog" onClick={() => setDmEditing(true)}>
                {e.dmEdit.open}
              </Button>
            )}
          </div>
        </div>
        {ledger?.dmChange && (
          <DmInventoryDialog
            open={dmEditing}
            onClose={() => setDmEditing(false)}
            coins={coins}
            book={book}
            content={content}
            labels={labels}
            dictionary={dictionary}
            lang={lang}
            defaultCondition={defaultCondition}
            onSave={ledger.dmChange}
          />
        )}
        {!equipment && ledgerNotes}
        {items.length === 0 && requests.length === 0 ? (
          <p className="text-xs text-fg-muted">{t.noEquipment}</p>
        ) : (
          <div
            className="realm-loose"
            data-fits={dragging?.from || dragging?.fromSlot ? 'yes' : undefined}
            data-over={looseOver || undefined}
            onDragOver={(event) => {
              if (!dragging?.from && !dragging?.fromSlot) return;
              event.preventDefault();
              setLooseOver(true);
            }}
            onDragLeave={() => setLooseOver(false)}
            onDrop={(event) => {
              event.preventDefault();
              setLooseOver(false);
              const line = readDragged(event);
              setDragging(null);
              // From a slot: taken off; from a pack: unpacked
              if (line?.fromSlot && equipment) {
                equipment.onChange(unequip(worn, line.fromSlot));
                return;
              }
              const from = line?.from;
              const entry = from ? packs[from]?.items.find((item) => item.ref === line.ref && (item.condition ?? null) === (line.condition ?? null)) : undefined;
              if (from && entry) savePacks(unpackItem(packs, from, entry, entry.quantity));
            }}
          >
          {(dragging?.from || dragging?.fromSlot) && <p className="realm-loose__hint">{dragging.fromSlot ? e.takeOffHere : dictionary.packs.unpackHere}</p>}
          <ItemCards
            cards={cards}
            dictionary={dictionary}
            lang={lang}
            draggable={!!equipment}
            onDragStart={setDragging}
            onDragEnd={() => setDragging(null)}
            onDetails={(card) => (card.line ? setDetailRef(card.line.ref, card.line.condition) : setTextView({ kind: 'details', line: card.key }))}
            onRepair={(card) => card.line?.condition && setRepairing({ ref: card.line.ref, condition: card.line.condition })}
            stateFilter={!equipment}
            onRemove={ledger && !ledger.readOnly ? (card, count) => void removeItems(card, count) : undefined}
            extra={ledger && requests.length > 0 ? <WaitingRequests requests={requests} labelOf={itemLabel} onWithdraw={ledger.withdrawItem} dictionary={dictionary} /> : undefined}
          />
          </div>
        )}
      </div>

      </div>

      {equipment && (
        <div className="realm-frame realm-surface realm-inventory-card" data-drawing="2">
          <PacksPanel
            containers={containers}
            packs={packs}
            companions={companions}
            labelOf={(line) => labelWithCondition({ ...line, quantity: 1 })}
            weightOf={(entry) => packWeight(entry, itemOf, equipment?.liquids)}
            dictionary={dictionary}
            lang={lang}
            dragging={dragging}
            canPack={(ref) => !isContainer(ref, itemOf)}
            onDragStart={setDragging}
            onDragEnd={() => setDragging(null)}
            onPack={pack}
            onUnpack={(key, line) => savePacks(unpackItem(packs, key, line, line.quantity))}
            onRename={(key, name) => savePacks(renamePack(packs, key, name))}
            onAssign={(key, companion) => savePacks(assignPack(packs, key, companion))}
            onDetails={(line) => setDetailRef(line.ref, line.condition)}
          />
        </div>
      )}

      {/* Coins with trades and the load side by side and equally high on wide screens, stacked on narrow ones */}
      <div className="grid gap-6 lg:grid-cols-2">
        {(hasCoins || ledger) && visible(searchId.coins) && (
          <div className="realm-frame realm-surface realm-inventory-card space-y-4 lg:only:col-span-2">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-serif text-lg font-bold text-heading mr-1">{t.coins}</h3>
              <CurrencyMenu choice={currency} labels={dictionary.currencies} />
              {ledger && ledger.actor === 'owner' && hasCoins && (
                <Button variant="ghost" size="sm" icon="swap" aria-expanded={exchanging} onClick={() => setExchanging((open) => !open)}>
                  {dictionary.currencies.exchange}
                </Button>
              )}
            </div>
            <ChosenCoins choice={currency} book={book} labels={dictionary.currencies} lang={lang} />
            {ledger && canTrade && (
              <div className="flex flex-wrap justify-end gap-2 border-t border-line-subtle pt-3">
                <Button
                  variant="secondary"
                  size="sm"
                  icon="handshake"
                  disabled={ledger.partners.length === 0 && ledger.parties.length === 0}
                  onClick={() => setTrading({ startNew: true })}
                >
                  {tr.newTradeOrGift}
                  {ledger.waitingCount > 0 && (
                    <span className="realm-trade-pill__count">
                      {ledger.waitingCount}
                      <span className="sr-only"> {formatMessage(tr.waitingCount, { count: ledger.waitingCount })}</span>
                    </span>
                  )}
                </Button>
              </div>
            )}
            {ledger && canTrade && <TradeList ledger={guardedLedger ?? ledger} lineText={lineText} dictionary={dictionary} inline onNew={() => setTrading({ startNew: true })} onOpen={(tradeId) => setTrading({ tradeId })} />}
            {exchanging && ledger && <ExchangeForm purse={coins} book={book} t={dictionary.currencies} lang={lang} onExchange={ledger.exchange} onClose={() => setExchanging(false)} />}
          </div>
        )}
        {equipment && (
          <div className="realm-frame realm-surface realm-inventory-card realm-inventory-supplies space-y-4 lg:only:col-span-2" data-drawing="2">
            <h3 className="font-serif text-lg font-bold text-heading">{sheet.creature ? dictionary.needs.load : dictionary.needs.heading}</h3>
            <NeedsBars
              loadOnly={sheet.creature !== undefined}
              food={equipment.sustenance?.food ?? 0}
              foodNeed={needs.food}
              water={equipment.sustenance?.water ?? 0}
              waterNeed={needs.water}
              weight={weight}
              capacity={capacity}
              fasting={equipment.sustenance?.fasting ?? 0}
              dictionary={dictionary}
              lang={lang}
              onSetFood={(food) => equipment.onLife({ sustenance: { ...(equipment.sustenance ?? EMPTY_SUSTENANCE), food } })}
              onSetWater={(water) => equipment.onLife({ sustenance: { ...(equipment.sustenance ?? EMPTY_SUSTENANCE), water } })}
            />
          </div>
        )}
      </div>

      {papers && <SheetDocuments {...papers} lang={lang} dictionary={dictionary} />}

      <div>
        {ledger && ledger.repairRequests.length > 0 && (
          <ul className="mt-3 space-y-2">
            {ledger.repairRequests.map((request) => (
              <li key={request.distributionId} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line-subtle bg-surface-sunken p-3 text-xs">
                <span className="flex flex-wrap items-center gap-2">
                  <Tag variant="warning">{c.repairPending}</Tag>
                  <span className="text-fg-secondary">{itemsText(request.items.filter((line) => line.quantity > 0), labelWithCondition, lang)}</span>
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  icon="close"
                  busy={deciding === `repair:${request.distributionId}`}
                  disabled={deciding !== null}
                  onClick={() => {
                    setDeciding(`repair:${request.distributionId}`);
                    ledger
                      .withdrawRepair(request.distributionId)
                      .then(() => showToast(c.repairWithdrawn))
                      .catch((err: unknown) => (isAlreadyDecided(err) ? showToast(c.alreadyDecided, 'info') : showToast(tr.failed, 'danger')))
                      .finally(() => setDeciding(null));
                  }}
                >
                  {c.repairWithdraw}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {usingOpen && (
        <ConsumablesDialog
          waters={waters.map((water) => ({ ...water, label: labels.entry('item', water.ref) }))}
          onDrinkWater={drinkWater}
          onFillWater={fillWater}
          itemOf={itemOf}
          items={consumables}
          labelOf={labelWithCondition}
          canUse={ledger !== null}
          doses={equipment?.doses}
          lang={lang}
          dictionary={dictionary}
          onUse={(line) => void consumeItem(line)}
          onClose={() => setUsingOpen(false)}
        />
      )}
      {textView && (
        <TextItems
          view={textView}
          onView={setTextView}
          items={items}
          available={available.items}
          ledger={ledger}
          onRemove={(item) => void removeItems({ line: null, key: itemKey(item), name: 'name' in item ? item.name : '' }, item.quantity)}
          asked={requests.flatMap((request) => (request.from ? [itemKey(request.from)] : []))}
          onAsk={ledger?.askItem ? (from) => setAsking({ from }) : null}
          onGive={ledger?.actor === 'owner' && ledger.partners.length + ledger.parties.length > 0 ? (give) => setTrading({ startNew: true, give }) : null}
          dictionary={dictionary}
          lang={lang}
        />
      )}
      {asking && ledger?.askItem && (
        <AskDialog characterId={ledger.characterId} from={asking.from} openCount={requests.length} content={content} labels={labels} book={book} onAsk={ledger.askItem} onClose={() => setAsking(null)} dictionary={dictionary} lang={lang} />
      )}
      {ledger && (
        <TradeDialog
          open={trading !== null}
          onClose={() => setTrading(null)}
          startNew={trading?.startNew ?? false}
          initialTrade={trading?.tradeId ?? null}
          give={trading?.give ?? null}
          ledger={guardedLedger ?? ledger}
          available={available}
          book={book}
          labelOf={itemLabel}
          categoryOf={categoryOf}
          lineText={lineText}
          dictionary={dictionary}
          lang={lang}
        />
      )}
      <DetailDrawer
        open={item !== null}
        title={item ? labels.text(item.name) : ''}
        picture={item && detailRef && <SrdAvatar kind="item" image={detailImage} size="md" shape="square" fallback={KIND_ICONS[cardKind(detailRef, item.data)]} />}
        note={item && <RarityName rarity={cardRarity(item.data)} dictionary={dictionary} />}
        subtitle={detail?.slot ? formatMessage(e.wornIn, { slot: e.slots[detail.slot] }) : undefined}
        onClose={close}
        closeLabel={dictionary.ui.close}
        footer={
          detail?.slot && equipment ? (
            <div className="flex flex-wrap justify-end gap-2">
              {/* Worn items have no card: a damaged one is repaired from its slot */}
              {care && detailRef && detail?.condition && needsRepair(detailRef, detail.condition) && (
                <Button
                  variant="ghost"
                  size="sm"
                  icon="wrench"
                  onClick={() => {
                    setRepairing({ ref: detailRef, condition: detail.condition! });
                    close();
                  }}
                >
                  {dictionary.itemConditions.repair}
                </Button>
              )}
              <Button
                variant="ghost"
                size="sm"
                icon="close"
                onClick={() => {
                  equipment.onChange(unequip(worn, detail.slot!));
                  close();
                }}
              >
                {e.takeOff}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                icon="swap"
                onClick={() => {
                  setChoosing(detail.slot!);
                  close();
                }}
              >
                {e.change}
              </Button>
            </div>
          ) : equipment && detail && slotFor(item, worn, itemOf) && looseOf(detail) > 0 ? (
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                variant="primary"
                size="sm"
                icon="shield-check"
                disabled={wearers.lock(item) !== null || (stages.find((stage) => stage.id === detail.condition)?.unusable ?? false)}
                aria-describedby={wearers.lock(item) ? 'item-wearers' : undefined}
                onClick={() => {
                  equipFrom({ ref: detail.ref, ...(detail.condition ? { condition: detail.condition } : {}) });
                  close();
                }}
              >
                {w.equip}
              </Button>
            </div>
          ) : undefined
        }
      >
        {item && detailRef && (
          <div className="space-y-4">
            <AiStageTag labels={dictionary.aiMark} marked={item.ai} />
            {equipment && item.data.wearers && <WearerNotice id="item-wearers" itemRef={detailRef} item={item} worn={detail?.slot !== undefined} ledger={ledger} dictionary={dictionary} />}
            <dl className="realm-item-facts">
              {/* The notice above already says whom the item fits */}
              {factsOf(detailRef, detail?.condition, item).filter(([label]) => label !== dictionary.wearers.fact || !equipment || !wearers.lock(item)).map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            {(() => {
              const durability = care?.durability(detailRef, detail?.condition);
              if (!durability) return null;
              return <FillSlider label={e.facts.durability} value={durability.left} max={durability.total} text={(left) => formatMessage(e.durabilityLeft, { left: Math.round(left), total: durability.total })} />;
            })()}
            {(() => {
              const fill = fillOf(detailRef, detail?.slot, item);
              if (!fill) return null;
              const water = waters.find((entry) => entry.ref === detailRef);
              return (
                <div className="space-y-2">
                  <FillSlider label={fill.label} value={fill.value} max={fill.max} text={fill.text} onSet={fill.onSet} />
                  {water && equipment && (
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="secondary" icon="droplet" disabled={water.pints <= 0} onClick={() => drinkWater(detailRef)}>
                        {e.drinkPint}
                      </Button>
                      <Button size="sm" variant="ghost" disabled={water.pints >= water.full} onClick={() => fillWater(detailRef)}>
                        {e.fillWater}
                      </Button>
                    </div>
                  )}
                </div>
              );
            })()}
            {ledger?.dmChange &&
              withStages &&
              (() => {
                const from = detail?.condition ?? defaultCondition;
                const held = items.filter((entry) => 'ref' in entry && entry.ref === detailRef && (entry.condition ?? defaultCondition) === from).reduce((sum, entry) => sum + entry.quantity, 0);
                return from && held > 0 ? (
                  <ConditionSetPanel key={`${detailRef}|${from}`} itemRef={detailRef} itemName={labels.entry('item', detailRef)} from={from} held={held} stages={stages} ledger={ledger} dictionary={dictionary} onDone={close} />
                ) : null;
              })()}
            {equipment && attunedOf(detailRef) !== null && <AttunementPanel itemRef={detailRef} attuned={equipment.attuned} onAttune={equipment.onAttune} dictionary={dictionary} />}
            {labels.text(item.description) && <RulesText text={labels.text(item.description)} />}
            {detailImage?.credit && <p className="break-words text-2xs text-fg-muted">{detailImage.credit}</p>}
          </div>
        )}
      </DetailDrawer>
      {care && (
        <RepairDrawer
          line={repairing}
          care={care}
          onClose={closeRepair}
          labels={labels}
          dictionary={dictionary}
          locale={lang}
          stageLabel={(id) => conditionName(id) ?? id}
          costLabel={(copper) => formatPurse(copperToCoins(copper, book), book, dictionary.currencies, lang)}
        />
      )}
    </section>
  );
}

/** Consumables to use, opened by clicking the portrait; searchable */
function ConsumablesDialog({
  waters,
  onDrinkWater,
  onFillWater,
  itemOf,
  items,
  labelOf,
  canUse,
  doses,
  lang,
  dictionary,
  onUse,
  onClose,
}: {
  waters: { ref: string; label: string; pints: number; full: number }[];
  onDrinkWater: (ref: string) => void;
  onFillWater: (ref: string) => void;
  itemOf: (ref: string) => Parameters<typeof consumeOf>[0];
  items: (HeldItem & { ref: string })[];
  labelOf: (item: HeldItem) => string;
  canUse: boolean;
  doses: Record<string, number> | undefined;
  lang: string;
  dictionary: TranslationDictionary;
  onUse: (line: WornItem) => void;
  onClose: () => void;
}) {
  const e = dictionary.characters.equipment;
  const [query, setQuery] = useState('');
  const needle = query.trim().toLocaleLowerCase();
  const shown = items.filter((entry) => !needle || labelOf(entry).toLocaleLowerCase().includes(needle));
  return (
    <Dialog open onClose={onClose} title={e.consumablesTitle} description={canUse ? e.consumablesHint : e.consumablesOutside} closeLabel={dictionary.ui.close}>
      <div className="space-y-3">
        {waters.length > 0 && (
          <ul className="space-y-1.5">
            {waters.map((water) => (
              <li key={water.ref} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line-subtle bg-surface px-3 py-2">
                <span className="min-w-0">
                  <span className="block truncate text-sm text-fg">{water.label}</span>
                  <span className="block text-2xs text-fg-muted">{formatMessage(e.liquidFill, { pints: formatMeasure(water.pints, 'pint'), capacity: formatMeasure(water.full, 'pint') })}</span>
                </span>
                <span className="flex gap-2">
                  <Button size="sm" variant="ghost" icon="droplet" disabled={water.pints >= water.full} onClick={() => onFillWater(water.ref)}>
                    {e.fillWater}
                  </Button>
                  <Button size="sm" variant="secondary" icon="droplet" disabled={water.pints <= 0} onClick={() => onDrinkWater(water.ref)}>
                    {e.drinkPint}
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        )}
        <SearchField label={e.search} hideLabel value={query} onChange={setQuery} placeholder={e.search} clearLabel={dictionary.ui.clearSearch} />
        {shown.length === 0 ? (
          <p className="py-4 text-center text-xs text-fg-muted">{items.length === 0 ? e.noConsumables : e.noMatches}</p>
        ) : (
          <ul className="space-y-1.5">
            {shown.map((entry) => {
              const healing = healingOf(itemOf(entry.ref));
              const verb = consumeOf(itemOf(entry.ref))?.verb ?? 'apply';
              return (
                <li key={`${entry.ref}|${entry.condition ?? ''}`} className="flex items-center justify-between gap-3 rounded-lg border border-line-subtle bg-surface px-3 py-2">
                  <span className="min-w-0">
                    <span className="block truncate text-sm text-fg">
                      {entry.quantity > 1 && <span className="mr-1.5 font-mono text-fg-muted">{entry.quantity}×</span>}
                      {labelOf(entry)}
                    </span>
                    {healing && <span className="block text-2xs text-fg-muted">{formatMessage(e.heals, { dice: localDice(healing, dictionary.characters.rolls) })}</span>}
                    {curesOf(itemOf(entry.ref)).length > 0 && (
                      <span className="block text-2xs text-fg-muted">
                        {formatMessage(e.cures, { conditions: new Intl.ListFormat(lang, { type: 'conjunction' }).format(curesOf(itemOf(entry.ref)).map((condition) => dictionary.vocabulary.conditions[condition])) })}
                      </span>
                    )}
                    {doses?.[entry.ref] !== undefined && <span className="block text-2xs text-fg-muted">{formatMessage(e.dosesOpen, { count: doses[entry.ref] })}</span>}
                  </span>
                  <Button
                    size="sm"
                    variant="secondary"
                    icon="flask"
                    disabled={!canUse}
                    aria-label={`${e.verbs[verb]}: ${labelOf(entry)}`}
                    onClick={() => {
                      onUse({ ref: entry.ref, ...(entry.condition ? { condition: entry.condition } : {}) });
                      onClose();
                    }}
                  >
                    {e.verbs[verb]}
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Dialog>
  );
}

/** Attunement of one magic item in its details: count, the switch and the SRD hint */
function AttunementPanel({ itemRef, attuned, onAttune, dictionary }: { itemRef: string; attuned: readonly string[]; onAttune: (ref: string, attuned: boolean) => void; dictionary: TranslationDictionary }) {
  const t = dictionary.characters.equipment.attunement;
  const on = attuned.includes(itemRef);
  const full = !on && attuned.length >= ATTUNEMENT_MAX;
  return (
    <section className="realm-tile space-y-2 p-3" aria-label={t.heading}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-fg-secondary">{formatMessage(t.count, { count: attuned.length, max: ATTUNEMENT_MAX })}</p>
        <Button size="sm" variant={on ? 'ghost' : 'secondary'} icon="sparkles" disabled={full} aria-pressed={on} onClick={() => onAttune(itemRef, !on)}>
          {on ? t.end : t.attune}
        </Button>
      </div>
      <p className={`text-2xs ${full ? 'text-warning' : 'text-fg-muted'}`}>{full ? t.full : t.hint}</p>
    </section>
  );
}
