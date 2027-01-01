/**
 * "Inventory" tab (redesign, stage 6): what the character wears, its coins
 * with trades, load and supplies on one side, its items, containers and
 * papers on the other. What can be done with an item stands in its window
 * (ItemWindow); dragging does the same on a computer, also onto the portrait.
 *
 * In a campaign, gold and items DM roles gave or took (inventory ledger,
 * phase P2c) are added to the starting equipment. DM roles change coins and
 * add items right here (DmInventoryDialog).
 */
import { durabilityOf } from '../../../lib/rules/srd521/durability';
import { useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import ActionMenu, { type ActionMenuItem } from '../../base/ActionMenu';
import Button from '../../base/Button';
import { later } from '../../base/Later';
import { uuidV7 } from '../../../lib/crypto/campaignContent';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/supplies';
import '../../../i18n/parts/items';
import '../../../i18n/parts/questMarks';
import '../../../i18n/parts/vocabulary';
import '../../../i18n/parts/wearers';
import '../../../i18n/parts/trades';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import type { CharacterSheet } from '../../../lib/rules/srd521/types';
import { tradeFromHash } from '../../../lib/characters/sheetTabs';
import { counted } from '../../../lib/ui/counted';
import { formatMessage } from '../../../lib/ui/format';
import { nextDose } from '../../../lib/play/state';
import { canTakeBack, type TakeBack } from './takeBack';
import type { ToggleCondition } from '../../../lib/play/conditions';
import { localDice } from '../../../lib/play/dice';
import { averageOfDice } from '../../../lib/rules/srd521/monsters';
import { applyInventoryChanges, itemKey, type HeldItem, type TransferLine } from '../../../lib/campaign/inventory';
import { isAlreadyDecided } from '../../../lib/campaign/inventoryStore';
import { contentKey } from '../../../lib/srd/content';
import { useItemCareContext } from '../useItemCare';
import { useSupplies } from '../useSupplies';
import RepairDrawer from './RepairDrawer';
import { itemFacts } from './itemFacts';
import ConditionSetPanel from './ConditionSetPanel';
import { defaultCurrencyBook } from '../../../lib/campaign/currency';
import { itemsText } from '../../campaign/distribution/shared';
import { openItemRequests } from '../../../lib/campaign/itemRequests';
import type { TextItem } from '../../../lib/campaign/textReplace';
import { formatPurse } from '../../campaign/currency/labels';
import { ChosenCoins, CurrencyMenu, useCurrencyChoice } from '../../campaign/currency/PurseView';
import { showToast, showUndoToast } from '../../../lib/ui/toast';
import type { InventoryLedgerView } from '../useInventoryLedger';
import { entryImage } from '../../../lib/srd/entryImage';
import { useWearerCheck } from '../wearer';
import type { RulesLabels } from '../labels';
import type { Roller } from '../../play/useRoller';
import SearchAlias from './SearchAlias';
import ItemSymbol from './ItemSymbol';
import { KIND_ICONS } from './itemIcons';
import { searchId, useSearchFilter } from './searchContext';
import { activeStages, conditionLevel, stageName } from '../../../lib/items/conditions';
import { defaultConditionOf } from '../../../lib/items/carried';
import type { ItemFilter } from '../../../lib/campaign/offerPicker';
import { pieceCost } from '../../../lib/items/bundles';
import { cardKind, cardRarity } from '../../../lib/items/cards';
import { weaponAttacks } from '../../../lib/play/attacks';
import { equip, unequip, assumedEquipped, bothHands, canUseUp, consumeOf, curesOf, dosesOf, EQUIPMENT_SLOTS, handednessOf, healingOf, refuel, setFuel, wornFromLines, type DraggedLine, type EquipmentSlot, type Equipped, type WornItem } from '../../../lib/play/equipment';
import { slotFor } from '../../../lib/play/slotFor';
import { arrivesLoose, assignPack, containersOf, contentsOf, isContainer, moveToPack, packedCount, packsNow, packWeight, renamePack, unpackItem, type Packs } from '../../../lib/play/packs';
import { readDragged, useOfferToPortrait } from '../../play/itemDrag';
import PacksPanel, { packName } from './PacksPanel';
import NeedsBars from './NeedsBars';
import { carriedWeight, carryingCapacity, COINS_PER_POUND, dailyNeeds, itemLength, itemWeight, liquidOf, PINTS_PER_GALLON, POUNDS_PER_PINT, waterIn } from '../../../lib/items/load';
import { drink, eat, EMPTY_SUSTENANCE, type Sustenance } from '../../../lib/play/sustenance';
import { itemCategory, itemUse } from '../../../lib/items/use';
import type { InventoryLedgerView as LedgerView } from '../useInventoryLedger';
import PaperDoll from './PaperDoll';
import WearerNotice from './WearerNotice';
import ItemCards, { type ItemCard } from './ItemCards';
import type { TradeGoods } from '../trades/goods';
import TradeList from '../trades/TradeList';
import DmInventoryDialog from './DmInventoryDialog';
import { SheetPapersContext } from '../../documents/SheetPapers';
import { useQuestMarks } from '../../quests/useQuestMarks';
import type { TextItemView } from './TextItems';
import { formatMeasure, formatUnits } from '../../../lib/ui/units';
import styles from '../../../styles/inventory.late.css?url';
import '../../../styles/sheet.css';

export { styles };

// Loaded with the first text item someone opens or writes down
const TextItems = later(() => import('./TextItems'));
const SheetDocuments = later(() => import('../../documents/SheetDocuments'), { start: 'seen' });
const TradeDialog = later(() => import('../trades/TradeDialog'));
const ItemWindow = later(() => import('./ItemWindow'));
const ConsumablesDialog = later(() => import('./ConsumablesDialog'));
const ItemNotices = later(() => import('./ItemNotices'));
const WaitingRequests = later(() => import('./WaitingRequests'));
const ExchangeDialog = later(() => import('../../campaign/currency/ExchangeDialog'));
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
  const quests = useQuestMarks(ledger !== null);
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
  // The hint of an offer leads to its trade: it opens as soon as it is loaded, once
  const negotiations = ledger?.negotiations;
  useEffect(() => {
    const look = () => {
      const tradeId = tradeFromHash(window.location.hash);
      if (!tradeId || !negotiations?.some(({ trade }) => trade.id === tradeId)) return;
      window.history.replaceState(window.history.state, '', '#inventory');
      setTrading((current) => current ?? { tradeId });
    };
    look();
    window.addEventListener('hashchange', look);
    return () => window.removeEventListener('hashchange', look);
  }, [negotiations]);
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
  const pictureOf = (ref: string) => {
    const item = itemOf(ref);
    return item ? (
      <span className="realm-item-picture">
        <ItemSymbol image={entryImage(item)} icon={KIND_ICONS[cardKind(ref, item.data)]} className="realm-item-picture__frame" />
      </span>
    ) : null;
  };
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
  const tradeGoods: TradeGoods = {
    available,
    held: { items, coins },
    book,
    labelOf: itemLabel,
    detailOf: (entry) => conditionName(entry.condition) ?? ('name' in entry ? (entry.text ?? null) : null),
    pictureOf: (entry) => ('ref' in entry ? pictureOf(entry.ref) : null) ?? (
      <span className="realm-item-picture">
        <ItemSymbol image={null} icon={KIND_ICONS.text} className="realm-item-picture__frame" />
      </span>
    ),
    categoryOf,
    contentsOf: (entry, count) => ('ref' in entry ? contentsOf(packs, containers, entry, count) : []),
    arrivesLoose: ({ items: given }) => arrivesLoose(given, itemOf),
    lineText,
  };
  const savePacks = (next: Packs) => equipment?.onPacks(packsNow(next, containers, heldOfLine));
  const wornCountOf = (line: WornItem) => EQUIPMENT_SLOTS.filter((slot) => worn[slot]?.ref === line.ref && (worn[slot]?.condition ?? null) === (line.condition ?? null)).length;
  const pack = (key: string, line: DraggedLine) => {
    const next = moveToPack(packs, key, line, heldOfLine(line), wornCountOf(line));
    if (next === packs) return;
    // From a slot it comes off too, in the same update
    if (line.fromSlot && equipment) equipment.onLife({ equipped: unequip(worn, line.fromSlot), packs: packsNow(next, containers, heldOfLine) });
    else savePacks(next);
  };
  /** How many of a line are not worn (in a pack or loose) */
  const looseOf = (line: { ref: string; condition?: string }) => heldOfLine(line) - wornCountOf(line);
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
  // Where the campaign keeps no track of provisions, nobody eats or drinks for the day
  const supplies = useSupplies();
  const loadOnly = sheet.creature !== undefined || !supplies.food;
  const usable = (ref: string) => canUseUp(itemOf(ref), supplies);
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
    if (liquid?.capacity && supplies.food) parts.push(formatMessage(e.liquidFill, { pints: formatUnits(waterIn(ref, quantity, liquid.capacity, equipment?.liquids), 'pint', lang), capacity: formatMeasure(liquid.capacity * quantity, 'pint', lang) }));
    else if (liquid?.contains) parts.push(formatMeasure(liquid.contains * quantity, 'pint', lang));
    const water = liquid?.capacity ? waterIn(ref, quantity, liquid.capacity, equipment?.liquids) * POUNDS_PER_PINT : 0;
    parts.push(formatMeasure(itemWeight(rules) * quantity + water, 'pound', lang));
    return parts.join(', ');
  };

  // Attunement is tracked only where the sheet is played; null for items that need none
  const attunedOf = (ref: string): boolean | null => (equipment && content.get('item', ref)?.data.magic?.attunement ? equipment.attuned.includes(ref) : null);

  const packLabel = (line: { ref: string; condition?: string }) => labelWithCondition({ ...line, quantity: 1 });
  /** Where pieces of a line are that don't lie loose: worn, in which container; with their number where that isn't all of them; `bare` behind a label that already says "in" */
  const placesOf = (line: WornItem, among: number, bare = false): string[] => {
    const wornCount = heldOfLine(line) - looseOf(line);
    const lying = containers.flatMap((container) => {
      const count = packs[container.key]?.items.find((entry) => entry.ref === line.ref && (entry.condition ?? null) === (line.condition ?? null))?.quantity ?? 0;
      const pack = packName(container, packs[container.key], packLabel);
      return count > 0 ? [{ count, text: bare ? pack : formatMessage(e.inPack, { pack }) }] : [];
    });
    return [...(wornCount > 0 && among === heldOfLine(line) ? [{ count: wornCount, text: e.states.worn }] : []), ...lying].map(({ count, text }) => (count < among ? formatMessage(e.someOf, { count, place: text }) : text));
  };
  /** The packs with every piece of a line taken out */
  const looseNow = (line: WornItem): Packs => containers.reduce((next, { key }) => unpackItem(next, key, line, heldOfLine(line)), packs);
  const looseLines = items.flatMap((entry) => {
    if (!('ref' in entry)) return [];
    const quantity = looseOf(entry) - packedCount(packs, entry);
    return quantity > 0 ? [{ ref: entry.ref, ...(entry.condition ? { condition: entry.condition } : {}), quantity }] : [];
  });

  const cards = items.flatMap((entry): ItemCard[] => {
    if (!('ref' in entry)) {
      return [
        { key: itemKey(entry), name: entry.name, quantity: entry.quantity, amount: null, effect: e.textItems.tag, kind: 'text', rarity: 'mundane', weight: 0, value: 0, worn: false, line: null, condition: null, unusable: false, places: [], quest: null },
      ];
    }
    const index = baseIndex.get(entry.ref);
    if (index !== undefined && !visible(searchId.item(index))) return [];
    const rules = content.get('item', entry.ref);
    const slot = wornSlotOf(entry.ref, entry.condition);
    const handed = handednessOf(rules);
    const kind = cardKind(entry.ref, rules?.data);
    const healing = healingOf(rules);
    const light = itemUse(rules).light;
    return [
      {
        key: `ref:${entry.ref}|${entry.condition ?? ''}`,
        name: labels.entry('item', entry.ref),
        quantity: entry.quantity,
        kind,
        image: entryImage(rules),
        rarity: cardRarity(rules?.data),
        weight: itemWeight(rules),
        value: pieceCost(rules) ?? 0,
        worn: slot !== null,
        line: { ref: entry.ref, ...(entry.condition ? { condition: entry.condition } : {}) },
        effect: healing
          ? formatMessage(t.atHandHeals, { dice: localDice(healing, dictionary.characters.rolls) })
          : light && !light.fuel
            ? formatMessage(e.lightHours, { hours: number.format(light.hours) })
            : [e.kinds[kind], handed ? e.handed[handed] : null].filter(Boolean).join(', '),
        condition: conditionName(entry.condition),
        unusable: stages.find((stage) => stage.id === entry.condition)?.unusable ?? false,
        level: ringOf(entry.ref, entry.condition),
        places: placesOf({ ref: entry.ref, ...(entry.condition ? { condition: entry.condition } : {}) }, entry.quantity),
        amount: amountText(entry.ref, entry.quantity, rules),
        measured: itemLength(rules) !== null,
        attuned: attunedOf(entry.ref),
        quest: quests.signs(entry)[0] ?? null,
        alias: index !== undefined ? <SearchAlias id={searchId.item(index)} /> : undefined,
      },
    ];
  });

  const canTrade = ledger !== null && (ledger.partners.length > 0 || ledger.parties.length > 0 || ledger.trades.length > 0 || ledger.negotiations.length > 0);

  // Using up a consumable: one fewer in a campaign; a healing potion rolls and heals
  const consumables = items.filter((entry): entry is HeldItem & { ref: string } => 'ref' in entry && usable(entry.ref));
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
      if (equipment && nourish && supplies.food) {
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
  useOfferToPortrait(dragging && equipment ? usable(dragging.ref) : null, (line) => {
    setDragging(null);
    void consumeItem(line);
  });
  // Water containers: drink a pint (an eighth of a gallon), or fill them up again
  const waterContainers = items.flatMap((entry) => {
    if (!('ref' in entry) || !supplies.food) return [];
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
        text: (pints) => formatMessage(e.liquidFill, { pints: formatUnits(pints, 'pint', lang), capacity: formatMeasure(water.full, 'pint', lang) }),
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

  // The window of an item: what can be done with it comes from here, its look from ItemWindow
  const itemWindow = () => {
    if (!item || !detail) return null;
    const line: WornItem = { ref: detail.ref, ...(detail.condition ? { condition: detail.condition } : {}) };
    const held = heldOfLine(line);
    const slot = detail.slot ?? wornSlotOf(line.ref, line.condition);
    const free = looseOf(line);
    const packable = !!equipment && containers.length > 0 && !isContainer(line.ref, itemOf) && free > 0;
    const water = waters.find((entry) => entry.ref === line.ref);
    const fuel = slot && worn[slot]?.ref === line.ref ? itemUse(item).light?.fuel : undefined;
    const oil = fuel ? items.find((entry): entry is HeldItem & { ref: string } => 'ref' in entry && entry.ref === fuel) : undefined;
    const from = detail.condition ?? defaultCondition;
    const stageName = conditionName(line.condition);
    const own: HeldItem = { ...line, quantity: 1 };
    const lineId = itemKey(own);
    const ordered = (ledger?.ordered ?? []).reduce((sum, entry) => sum + ('ref' in entry && contentKey(entry.ref) === contentKey(line.ref) ? entry.quantity : 0), 0);
    const leaving = (count: number) => ({ ref: line.ref, items, count: count + ordered });
    const verb = equipment && ledger && usable(line.ref) ? (consumeOf(item)?.verb ?? 'apply') : null;
    return (
      <ItemWindow
        key={`${line.ref}|${line.condition ?? ''}`}
        item={item}
        itemRef={line.ref}
        name={labels.text(item.name)}
        text={labels.text(item.description)}
        // The notice above already says whom the item fits
        facts={factsOf(line.ref, line.condition, item).filter(([label]) => label !== dictionary.wearers.fact || !equipment || !wearers.lock(item))}
        level={ringOf(line.ref, line.condition)}
        worn={
          equipment
            ? {
                slot: slot === 'mainHand' && bothHands(worn, itemOf) ? dictionary.characters.play.inBothHands : slot ? e.slots[slot] : null,
                canEquip: free > 0 && slotFor(item, worn, itemOf) !== null,
                blocked: wearers.lock(item) !== null ? 'item-wearers' : stages.find((stage) => stage.id === line.condition)?.unusable ? 'item-condition' : null,
                onEquip: () => {
                  equipFrom(line);
                  close();
                },
                onTakeOff: () => {
                  if (slot) equipment.onChange(unequip(worn, slot));
                  close();
                },
                onChange: () => {
                  setChoosing(slot);
                  close();
                },
              }
            : null
        }
        attunement={equipment && attunedOf(line.ref) !== null ? equipment : null}
        held={held}
        quests={quests.signs(own)}
        onRemove={
          ledger && !ledger.readOnly && held > 0
            ? {
                ask: ledger.actor !== 'owner',
                warns: (count) => quests.short(leaving(count)) !== null,
                warning: async (count) => {
                  const quest = await quests.asks(leaving(count), ledger.actor === 'owner' ? ledger.characterId : null);
                  return quest && formatMessage(quest.use === 'bring' ? dictionary.questMarks.dropNeeded : dictionary.questMarks.dropAsk, { item: labels.entry('item', line.ref), quest: quest.title });
                },
                run: (count) => void removeItems({ line, key: lineId, name: labels.entry('item', line.ref) }, count),
              }
            : null
        }
        place={
          packable
            ? {
                text: placesOf(line, free, true).join(', ') || e.loose,
                choices: [
                  { id: 'loose', label: e.loose, onSelect: () => savePacks(looseNow(line)) },
                  ...containers.map((container) => ({ id: container.key, label: packName(container, packs[container.key], packLabel), onSelect: () => pack(container.key, line) })),
                ],
              }
            : null
        }
        condition={
          care && stageName
            ? {
                name: stageName,
                durability: care.durability(line.ref, line.condition),
                onRepair:
                  line.condition && care.needsRepair(line.ref, line.condition)
                    ? () => {
                        setRepairing({ ref: line.ref, condition: line.condition! });
                        close();
                      }
                    : null,
              }
            : null
        }
        fill={fillOf(line.ref, slot ?? undefined, item)}
        fillActions={[
          ...(water && equipment
            ? [
                { id: 'drink', label: e.drinkPint, icon: 'droplet' as const, disabled: water.pints <= 0, onSelect: () => drinkWater(line.ref) },
                { id: 'fill', label: e.fillWater, icon: 'droplet' as const, disabled: water.pints >= water.full, onSelect: () => fillWater(line.ref) },
              ]
            : []),
          ...(slot && oil && ledger ? [{ id: 'refuel', label: formatMessage(e.refuelWith, { fuel: labels.entry('item', oil.ref) }), icon: 'flame' as const, onSelect: () => void refuelSlot(slot, { ref: oil.ref, ...(oil.condition ? { condition: oil.condition } : {}) }) }] : []),
        ]}
        onGive={
          ledger?.actor === 'owner' && ledger.partners.length + ledger.parties.length > 0
            ? () => {
                setTrading({ startNew: true, give: { ...line, quantity: 1 } });
                close();
              }
            : null
        }
        use={verb ? { label: e.verbs[verb], onUse: () => void consumeItem(line) } : null}
        notice={equipment && item.data.wearers && <WearerNotice id="item-wearers" itemRef={line.ref} item={item} worn={slot !== null} ledger={ledger} dictionary={dictionary} />}
        settings={
          ledger?.dmChange && withStages && from && held > 0 ? (
            <ConditionSetPanel key={`${line.ref}|${from}`} itemRef={line.ref} itemName={labels.entry('item', line.ref)} from={from} held={held} stages={stages} ledger={ledger} dictionary={dictionary} onDone={close} />
          ) : null
        }
        dictionary={dictionary}
        onClose={close}
      />
    );
  };

  // Below the worn equipment; where nothing is worn (NPCs without values, someone looking only) above the items
  const ledgerNotes = ledger && ledger.unreadable > 0 && <p className="mt-2 text-2xs text-warning">{formatMessage(t.campaignInventoryUnreadable, { count: ledger.unreadable })}</p>;
  const writeDown = () => setTextView({ kind: 'form', line: null, changeId: uuidV7() });
  /** What can come into the inventory by hand, one menu for players and DM roles */
  const adding: ActionMenuItem[] = [
    ...(ledger?.dmChange ? [{ id: 'edit', label: e.dmEdit.open, hint: e.dmEdit.openHint, icon: 'coins' as const, onSelect: () => setDmEditing(true) }] : []),
    ...(ledger?.writeText ? [{ id: 'text', label: e.textItems.add, hint: ledger.dmChange ? e.textItems.addHintDm : e.textItems.addHint, icon: 'pencil' as const, onSelect: writeDown }] : []),
    ...(ledger?.askItem ? [{ id: 'ask', label: e.textItems.ask, hint: e.textItems.askHint, icon: 'heart-handshake' as const, onSelect: () => setAsking({ from: null }) }] : []),
  ];
  const heading = (title: string, actions: ReactNode) => (
    <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4">
      <h3 className="realm-sheet-title">{title}</h3>
      <div className="-ml-2.5 flex flex-wrap gap-x-1">{actions}</div>
    </div>
  );
  /** Taken off a slot or out of a container when dropped onto the items */
  const loosens = !!dragging?.from || !!dragging?.fromSlot;
  const showCoins = (hasCoins || ledger) && visible(searchId.coins);
  const own = (equipment || showCoins) && (
    <div className="realm-sheet-column">
      {equipment && (
        <section>
          {heading(
            t.equipment,
            <Button variant="ghost" size="sm" icon="flask" aria-haspopup="dialog" onClick={() => setUsingOpen(true)}>
              {e.use}
            </Button>,
          )}
          <PaperDoll
            blocked={(line) => stages.find((stage) => stage.id === line.condition)?.unusable ?? false}
            equipped={worn}
            onChange={wear}
            lock={(line) => wearers.lock(itemOf(line.ref))}
            items={items}
            itemOf={itemOf}
            labelOf={wornLabel}
            levelOf={(line) => ringOf(line.ref, line.condition)}
            portrait={portrait}
            dictionary={dictionary}
            dragging={dragging}
            onDragEnd={() => setDragging(null)}
            canUse={usable}
            onPortrait={(dropped) => (dropped ? void consumeItem(dropped) : setUsingOpen(true))}
            onRefuel={(slot, fuel) => void refuelSlot(slot, fuel)}
            onDetails={(slot, line) => setDetailRef(line.ref, line.condition, slot)}
            choosing={choosing}
            onChoose={setChoosing}
            onDragStart={setDragging}
            attunedRefs={equipment.attuned}
          />
          {ledgerNotes}
        </section>
      )}
      {showCoins && (
        <section className="space-y-3">
          {heading(
            t.coins,
            <>
              {ledger && ledger.actor === 'owner' && hasCoins && (
                <Button variant="ghost" size="sm" icon="swap" aria-haspopup="dialog" onClick={() => setExchanging(true)}>
                  {e.exchange}
                </Button>
              )}
              {ledger && canTrade && (
                <Button variant="ghost" size="sm" icon="handshake" disabled={ledger.partners.length === 0 && ledger.parties.length === 0} onClick={() => setTrading({ startNew: ledger.trades.length + ledger.negotiations.length === 0 })}>
                  {tr.newTradeOrGift}
                  {ledger.waitingCount > 0 && (
                    <span className="realm-trade-pill__count">
                      {ledger.waitingCount}
                      <span className="sr-only"> {counted(tr.waitingCount, ledger.waitingCount, lang)}</span>
                    </span>
                  )}
                </Button>
              )}
            </>,
          )}
          <CurrencyMenu choice={currency} labels={dictionary.currencies} />
          <ChosenCoins choice={currency} book={book} labels={dictionary.currencies} lang={lang} />
          {exchanging && ledger && <ExchangeDialog purse={currency.shown} book={book} dictionary={dictionary} lang={lang} onExchange={ledger.exchange} onClose={() => setExchanging(false)} />}
          {ledger && canTrade && <TradeList ledger={guardedLedger ?? ledger} goods={tradeGoods} dictionary={dictionary} inline onOpen={(tradeId) => setTrading({ tradeId })} />}
        </section>
      )}
      {equipment && (
        <section>
          <h3 className="realm-sheet-title">{loadOnly ? dictionary.needs.load : dictionary.needs.heading}</h3>
          <NeedsBars
            loadOnly={loadOnly}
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
        </section>
      )}
    </div>
  );

  return (
    <div>
      {ledger && (ledger.replacedAt.size > 0 || ledger.requestEntries.length > requests.length) && (
        <ItemNotices ledger={ledger} skipped={skipped} book={book} labelOf={(entry) => ('ref' in entry && !itemOf(entry.ref) ? null : itemLabel(entry))} dictionary={dictionary} lang={lang} />
      )}
      {/* What the character wears and owns beside the items, so they can be dragged onto the slots; on phones below each other */}
      <div className="realm-sheet-columns">
        {own}
        <div className="realm-sheet-column">
          <section>
            {heading(
              e.itemsHeading,
              adding.length > 0 && (
                <ActionMenu
                  label={e.textItems.menu}
                  trigger={{ icon: 'chevron-down', leading: 'plus', className: 'realm-btn realm-btn--ghost realm-btn--sm', text: e.textItems.menu }}
                  items={adding}
                />
              ),
            )}
            {!equipment && ledgerNotes}
            {items.length === 0 && requests.length === 0 ? (
              <p className="text-xs text-fg-muted">{t.noEquipment}</p>
            ) : (
              <div
                className="realm-item-drop"
                data-fits={loosens ? 'yes' : undefined}
                data-over={looseOver || undefined}
                onDragOver={(event) => {
                  if (!loosens) return;
                  event.preventDefault();
                  setLooseOver(true);
                }}
                onDragLeave={() => setLooseOver(false)}
                onDrop={(event) => {
                  event.preventDefault();
                  setLooseOver(false);
                  const line = readDragged(event);
                  setDragging(null);
                  // From a slot: taken off; from a container: unpacked
                  if (line?.fromSlot && equipment) {
                    equipment.onChange(unequip(worn, line.fromSlot));
                    return;
                  }
                  const from = line?.from;
                  const entry = from ? packs[from]?.items.find((item) => item.ref === line.ref && (item.condition ?? null) === (line.condition ?? null)) : undefined;
                  if (from && entry) savePacks(unpackItem(packs, from, entry, entry.quantity));
                }}
              >
                {loosens && <p className="text-center text-2xs text-gold">{dragging?.fromSlot ? e.takeOffHere : dictionary.packs.unpackHere}</p>}
                <ItemCards
                  cards={cards}
                  dictionary={dictionary}
                  lang={lang}
                  draggable={!!equipment}
                  onDragStart={setDragging}
                  onDragEnd={() => setDragging(null)}
                  onDetails={(card) => (card.line ? setDetailRef(card.line.ref, card.line.condition) : setTextView({ kind: 'details', line: card.key }))}
                  extra={ledger && requests.length > 0 ? <WaitingRequests requests={requests} labelOf={itemLabel} onWithdraw={ledger.withdrawItem} dictionary={dictionary} /> : undefined}
                />
              </div>
            )}
            {ledger && ledger.repairRequests.length > 0 && (
              <ul className="realm-surface realm-list-rule mt-3 px-3 py-1">
                {ledger.repairRequests.map((request) => (
                  <li key={request.distributionId} className="flex flex-wrap items-center justify-between gap-x-2">
                    <span className="min-w-40 flex-1 text-xs">
                      <span className="block text-fg">{itemsText(request.items.filter((line) => line.quantity > 0), labelWithCondition, lang)}</span>
                      <span className="block text-2xs text-warning">{c.repairPending}</span>
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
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
          </section>
          {equipment && containers.length > 0 && (
            <PacksPanel
              containers={containers}
              packs={packs}
              companions={companions}
              itemOf={itemOf}
              labelOf={packLabel}
              weightOf={(entry) => packWeight(entry, itemOf, equipment.liquids)}
              dictionary={dictionary}
              lang={lang}
              dragging={dragging}
              loose={looseLines}
              canPack={(ref) => !isContainer(ref, itemOf)}
              onDragStart={setDragging}
              onDragEnd={() => setDragging(null)}
              onPack={pack}
              onUnpack={(key, lines) => savePacks(lines.reduce((next, line) => unpackItem(next, key, line, line.quantity), packs))}
              onRename={(key, name) => savePacks(renamePack(packs, key, name))}
              onAssign={(key, companion) => savePacks(assignPack(packs, key, companion))}
              onDetails={(line) => setDetailRef(line.ref, line.condition)}
            />
          )}
          {papers && <SheetDocuments {...papers} lang={lang} dictionary={dictionary} />}
        </div>
      </div>

      {ledger?.dmChange && (
        <DmInventoryDialog open={dmEditing} onClose={() => setDmEditing(false)} coins={coins} book={book} content={content} labels={labels} dictionary={dictionary} lang={lang} defaultCondition={defaultCondition} onSave={ledger.dmChange} />
      )}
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
      {ledger && trading && (
        <TradeDialog
          onClose={() => setTrading(null)}
          startNew={trading.startNew ?? false}
          initialTrade={trading.tradeId ?? null}
          give={trading.give ?? null}
          ledger={guardedLedger ?? ledger}
          goods={tradeGoods}
          dictionary={dictionary}
          lang={lang}
        />
      )}
      {itemWindow()}
      {care && repairing && (
        <RepairDrawer
          line={repairing}
          picture={pictureOf(repairing.ref)}
          care={care}
          book={book}
          onClose={closeRepair}
          labels={labels}
          dictionary={dictionary}
          locale={lang}
        />
      )}
    </div>
  );
}
