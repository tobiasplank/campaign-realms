/**
 * Inventory ledger of a campaign (plan 20261211_plan_campaign_dashboard_modules.md,
 * section 3, phase P2c). Pure functions; storage is in inventoryStore.ts.
 *
 * Sheets are signed by their owner, so gold and items a character gains or
 * loses in play are entries of the ledger (`campaign_inventory_entries`).
 * The sheet adds them to its starting equipment. One entry holds the change
 * of one character; its `id` lets clients drop copies the server might
 * replay.
 *
 * Version 2 counts coins one by one (`Purse`, see currency.ts). Version 1
 * entries held a copper value; they still count, as the largest SRD coins
 * when given and through change when taken.
 *
 * A change belongs to a character or to a party storage. Transfers between
 * a storage and member characters write one change per holder; the storage
 * change lists the character changes (`transfer`), so every member can
 * check that the storage gives or takes exactly what the characters get.
 */
import type { InventoryEntry } from '../rules/srd521/types';
import { STAGE_ID, activeStages, defaultStage, stageOf, type ConditionSettings } from '../items/conditions';
import { parseShopTradeRef, type ShopTradeRef } from '../shops/orderShape';
import {
  STANDARD_CURRENCY,
  addPurses,
  currencyOf,
  defaultCurrencyBook,
  isEvenExchange,
  largestCoins,
  parsePurse,
  purseValue,
  splitCoinKey,
  takeFromPurse,
  type CurrencyBook,
  type Purse,
} from './currency';
import { withRevision } from '../srd/content';
import { hasOnly, isObject, UUID } from '../validate';
import { FREE_TEXT_ITEM_RULES, type FreeTextItemRule } from './freeTextRule';
import { parseWikiImage, type WikiImage } from '../wiki/imagePayload';

export const INVENTORY_VERSION = 2;

export const INVENTORY_LIMITS = {
  /** Copper pieces in one change and in a total (10 million gp) */
  coins: 1_000_000_000,
  items: 50,
  quantity: 10_000,
  name: 120,
  /** Description of a text item */
  text: 1000,
  reason: 200,
  /** Different text items a member's own entries may bring a character to */
  textItems: 100,
  /** Open requests for items per character (also enforced by `request_item`) */
  requests: 10,
} as const;

export { FREE_TEXT_ITEM_RULES, type FreeTextItemRule };

/**
 * Description and picture of a text item (plan 06, phase 2). They stand in
 * the ledger beside the name, so they travel with the item (gift, trade,
 * storage) and are readable for exactly those who read the entry. Items of
 * one name with different details are different items: nobody's text is
 * replaced by a gift or a deposit. Lines without the details (pieces that go,
 * the list of the other side) name them by their `mark`.
 */
export interface TextDetails {
  text?: string;
  image?: Omit<WikiImage, 'alt'>;
}

/** The details of a line, for a copy of it */
export const textDetails = (item: ItemChange | TextDetails): TextDetails => ({
  ...('text' in item && item.text ? { text: item.text } : {}),
  ...('image' in item && item.image ? { image: item.image } : {}),
});

const MARK = /^[0-9a-f]{14}$/;

/** Short fingerprint (cyrb53) of the details; tells lines apart, protects nothing */
function markOf(details: TextDetails): string {
  const source = JSON.stringify([details.text ?? '', details.image?.path ?? '']);
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let index = 0; index < source.length; index += 1) {
    const code = source.charCodeAt(index);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(16).padStart(14, '0');
}

/** Mark of a text item's details; '' for one that is only a name */
export function textMark(item: ItemChange): string {
  if ('ref' in item) return '';
  return item.text || item.image ? markOf(item) : (item.mark ?? '');
}

/**
 * One item of a change: a rules item (SRD or campaign content reference)
 * or free text without rules values. Negative quantities take items away.
 * `condition` is the stage id of the item condition (phase L); entries
 * without one count as the campaign's default stage.
 */
export type ItemChange = ({ ref: string; quantity: number } | ({ name: string; quantity: number; mark?: string } & TextDetails)) & { condition?: string };

/**
 * What a change is, when not written by a DM role:
 * - exchange: the owner swaps coins of one currency at equal value
 * - deposit: a member gives from their character to the party storage
 * - withdrawal: a member takes from the storage, approved by a DM role or the leader
 * - leader: the party leader hands out from the storage to member characters
 * - trade: a gift or trade between two characters, confirmed by the receiving side
 * - condition: the owner moves own items to another condition stage (wear,
 *   repair; phase L), optionally paying material; every line has a stage and
 *   the lines of each item add up to zero
 * - shop: the owner buys or sells in a shop (phase H); always a request that
 *   a DM browser checks against the shop and books
 * - use: the owner uses up consumables
 * - recover: the owner picks spent ammunition up again: rules items only, at
 *   most half of what they used up of each since they last did
 * - gift: the owner books coins and items a homebrew grant of the build gives
 *   (phase M6); waits until a DM browser checked it against the approved build
 * - text: the owner writes down, renames or recounts text items: names only,
 *   no coins, no rules items, no stages (plan 20261221_plan_next_stage/06_text_items.md)
 * - replace: a DM role exchanges a text item for another item, or takes that
 *   back; one line goes, one comes, the same number of pieces. It counts only
 *   while the holder holds what goes, so two DM roles never exchange it twice
 * - ask: the owner asks a DM role for an item (phase 6): one line, what they
 *   would like, and `from`, the text item it should replace. It never counts
 * - answer: the DM role's answer to one request (`request`): at most one item
 *   that comes, the text item that goes, and what is paid; nothing at all for
 *   a no. Counts once per request (`answerIdOf`) and only as a whole
 */
export const CHANGE_KINDS = ['exchange', 'deposit', 'withdrawal', 'leader', 'trade', 'condition', 'shop', 'use', 'gift', 'text', 'replace', 'ask', 'answer', 'recover'] as const;
export type ChangeKind = (typeof CHANGE_KINDS)[number];

/** Coins and items of one side of a transfer */
export interface TransferLine {
  coins: Purse;
  items: ItemChange[];
}

interface ChangeBody {
  v: typeof INVENTORY_VERSION;
  /** Unique per change; copies with the same id count once */
  id: string;
  /** Coins to add (negative to take), keyed by `<currencyId>:<coinId>` */
  coins: Purse;
  items: ItemChange[];
  reason: string;
  kind?: ChangeKind;
  /** Storage side of a transfer, or both sides of a trade: the change of each character, by character id */
  transfer?: Record<string, TransferLine>;
  /**
   * Negotiated trades: what each character puts on the table (positive
   * counts), by character id. `transfer` is their net result; the offers
   * keep apart what each side gives when both give the same kind of coin.
   */
  offers?: Record<string, TransferLine>;
  /** Shop requests: the shop and the order (kind 'shop' only) */
  shop?: ShopTradeRef;
  /** Gifts of a grant: its booking key and the level it is owed for (kind 'gift' only) */
  gift?: GiftRef;
  /** Requests for an item: the text item it should replace (kind 'ask' only) */
  from?: ItemChange;
  /** Answers: the id of the request (kind 'answer' only) */
  request?: string;
  /** Copper value of a version 1 entry (read only, never written) */
  legacyCopper?: number;
}

export type InventoryChange = ChangeBody & ({ characterId: string; partyId?: undefined } | { partyId: string; characterId?: undefined });

/**
 * A change as it counts for a holder. `strict`: written by a member, not a
 * DM role, or an exchange of a text item; it applies only as a whole and only while the holder holds every
 * coin and item it takes (audit WP-05, F-A5-1). DM changes are clamped.
 */
export type CountedChange = InventoryChange & { strict?: true };

/**
 * Under which id a change counts once. The ids of undone exchanges and of
 * answers follow from ids members know, so a member could take them first.
 * Only DM roles write these kinds (`changeAllowed`); they count apart from
 * everything else.
 */
export const countingId = ({ id, kind }: Pick<InventoryChange, 'id' | 'kind'>): string => (kind === 'replace' || kind === 'answer' ? `${kind}:${id}` : id);

/** Ledger key of a holder: the character id, or `party:<id>` */
export const holderKey = (change: Pick<InventoryChange, 'characterId' | 'partyId'>): string =>
  change.partyId ? `party:${change.partyId}` : (change.characterId ?? '');

/** A line of the inventory after all changes; `condition` only while conditions are on */
export type HeldItem = ItemChange;

export interface Holdings {
  coins: Purse;
  items: HeldItem[];
}

const REF = /^[a-z0-9:@._-]{1,200}$/i;
const isInt = (value: unknown, min: number, max: number): value is number => Number.isInteger(value) && (value as number) >= min && (value as number) <= max;

function parseDetails({ text, image }: Record<string, unknown>): TextDetails | null {
  if (text !== undefined && (typeof text !== 'string' || !text.trim() || text.length > INVENTORY_LIMITS.text)) return null;
  const picture = image === undefined || (isObject(image) && 'alt' in image) ? null : parseWikiImage(image);
  if (image !== undefined && !picture) return null;
  return { ...(typeof text === 'string' ? { text } : {}), ...(picture ? { image: picture } : {}) };
}

export function parseItem(value: unknown): ItemChange | null {
  if (!isObject(value) || !hasOnly(value, ['ref', 'name', 'quantity', 'condition', 'text', 'image', 'mark'])) return null;
  const { ref, name, quantity, condition, mark } = value;
  if (!isInt(quantity, -INVENTORY_LIMITS.quantity, INVENTORY_LIMITS.quantity) || quantity === 0) return null;
  if (condition !== undefined && (typeof condition !== 'string' || !STAGE_ID.test(condition))) return null;
  const stage = typeof condition === 'string' ? { condition } : {};
  const details = parseDetails(value);
  // Only pieces that come carry details, and only text items have any
  if (!details || (Object.keys(details).length > 0 && (ref !== undefined || quantity < 0))) return null;
  // A mark stands for details that are written elsewhere
  if (mark !== undefined && (typeof mark !== 'string' || !MARK.test(mark) || ref !== undefined || Object.keys(details).length > 0)) return null;
  if (typeof ref === 'string' && name === undefined && REF.test(ref)) return { ref: withRevision(ref), quantity, ...stage };
  if (typeof name === 'string' && ref === undefined) {
    const trimmed = name.trim();
    if (trimmed.length > 0 && trimmed.length <= INVENTORY_LIMITS.name) return { name: trimmed, quantity, ...details, ...(typeof mark === 'string' ? { mark } : {}), ...stage };
  }
  return null;
}

/** Ledger key of a line; the same item in another condition, or a text item with other details, is another line */
export function itemKey(item: HeldItem | ItemChange): string {
  const mark = textMark(item);
  return `${'ref' in item ? `ref:${item.ref}` : `name:${item.name.toLocaleLowerCase()}${mark ? `#${mark}` : ''}`}${item.condition ? `|${item.condition}` : ''}`;
}

/** So many pieces of a held line, still that very line: with its condition and, for a text item, its details */
export const piecesOf = (item: HeldItem, quantity: number): ItemChange => ({
  ...('ref' in item ? { ref: item.ref, quantity } : { name: item.name, quantity, ...textDetails(item) }),
  ...(item.condition ? { condition: item.condition } : {}),
});

/** Pieces that come name their details in full, never only by their mark */
const onlyMarked = (item: ItemChange) => 'name' in item && item.mark !== undefined && item.quantity > 0;

const V1_KEYS = ['v', 'id', 'characterId', 'coins', 'items', 'reason'];
const V2_KEYS = ['v', 'id', 'characterId', 'partyId', 'coins', 'items', 'reason', 'kind', 'transfer', 'offers', 'shop', 'gift', 'from', 'request'];

/** A booked gift: `giftId` of `src/lib/rules/srd521/gifts.ts` without the level */
export interface GiftRef {
  key: string;
  level: number;
}

const GIFT_KEY = /^[a-z0-9:@._-]{1,300}$/i;

export function parseGiftRef(value: unknown): GiftRef | null {
  if (!isObject(value) || !hasOnly(value, ['key', 'level'])) return null;
  const { key, level } = value;
  return typeof key === 'string' && GIFT_KEY.test(key) && isInt(level, 1, 20) ? { key, level } : null;
}
/** Characters in one transfer (a leader hands out to at most this many) */
const MAX_TRANSFER = 100;

function parseItems(value: unknown): ItemChange[] | null {
  if (!Array.isArray(value) || value.length > INVENTORY_LIMITS.items) return null;
  const parsed = value.map(parseItem);
  return parsed.some((item) => item === null) ? null : (parsed as ItemChange[]);
}

function parseTransfer(value: unknown): Record<string, TransferLine> | null {
  if (!isObject(value)) return null;
  const entries = Object.entries(value);
  if (entries.length === 0 || entries.length > MAX_TRANSFER) return null;
  const result: Record<string, TransferLine> = {};
  for (const [characterId, line] of entries) {
    if (!UUID.test(characterId) || !isObject(line) || Object.keys(line).some((key) => key !== 'coins' && key !== 'items')) return null;
    const coins = parsePurse(line.coins, true);
    const items = parseItems(line.items);
    if (!coins || !items) return null;
    result[characterId] = { coins, items };
  }
  return result;
}

/** One line goes and one comes, as many pieces, and at least one of them is a text item */
const isExchangeOfOne = (items: readonly ItemChange[]) =>
  items.length === 2 && items[0].quantity === -items[1].quantity && items.some((item) => 'name' in item) && itemKey(items[0]) !== itemKey(items[1]);

/** The parts only requests and their answers have; null when the change is none of its kind */
function parseRequest(value: Record<string, unknown>, kind: unknown, holder: object, coins: Purse, items: readonly ItemChange[]): Pick<ChangeBody, 'from' | 'request'> | null {
  const { from, request } = value;
  const comes = items.filter((item) => item.quantity > 0);
  const goes = items.filter((item) => item.quantity < 0);
  if (kind === 'ask') {
    if (request !== undefined || 'partyId' in holder || Object.keys(coins).length > 0 || comes.length !== 1 || goes.length > 0 || comes[0].condition !== undefined || Object.keys(textDetails(comes[0])).length > 0) return null;
    if (from === undefined) return {};
    const line = parseItem(from);
    return line && 'name' in line && line.quantity === -comes[0].quantity ? { from: line } : null;
  }
  if (from !== undefined) return null;
  if (kind !== 'answer') return request === undefined ? {} : null;
  if (typeof request !== 'string' || !UUID.test(request) || 'partyId' in holder || comes.length > 1 || goes.length > 1 || (comes.length === 0 && Object.keys(coins).length > 0)) return null;
  // Only a text item goes, and only for something that comes
  return goes.length === 0 || (comes.length === 1 && 'name' in goes[0]) ? { request } : null;
}

/** Checks a decrypted change; null when anything is off */
export function parseInventoryChange(value: unknown): InventoryChange | null {
  if (!isObject(value) || (value.v !== 1 && value.v !== INVENTORY_VERSION)) return null;
  const { id, characterId, partyId, coins, reason, kind } = value;
  if (typeof id !== 'string' || !UUID.test(id)) return null;
  const holder =
    typeof characterId === 'string' && UUID.test(characterId) && partyId === undefined
      ? { characterId }
      : typeof partyId === 'string' && UUID.test(partyId) && characterId === undefined && value.v === INVENTORY_VERSION
        ? { partyId }
        : null;
  if (!holder) return null;
  if (typeof reason !== 'string' || reason.length > INVENTORY_LIMITS.reason) return null;
  const list = parseItems(value.items);
  if (!list || list.some(onlyMarked)) return null;
  if (value.v === 1) {
    if (!hasOnly(value, V1_KEYS)) return null;
    if (!isInt(coins, -INVENTORY_LIMITS.coins, INVENTORY_LIMITS.coins) || (coins === 0 && list.length === 0)) return null;
    return { v: INVENTORY_VERSION, id, ...holder, coins: {}, items: list, reason, ...(coins !== 0 ? { legacyCopper: coins } : {}) };
  }
  if (!Object.keys(value).every((key) => V2_KEYS.includes(key))) return null;
  if (kind !== undefined && !(CHANGE_KINDS as readonly unknown[]).includes(kind)) return null;
  const purse = parsePurse(coins, true);
  // An answer may give nothing, and so may the table of a trade: papers lie beside it (tradePapers.ts). So does the order of a paper that costs nothing
  const paperOrder = kind === 'shop' && isObject(value.shop) && isObject(value.shop.order) && value.shop.order.papers !== undefined;
  if (!purse || (Object.keys(purse).length === 0 && list.length === 0 && kind !== 'answer' && !paperOrder && !(kind === 'trade' && value.offers !== undefined))) return null;
  if (kind === 'exchange' && (list.length > 0 || 'partyId' in holder)) return null;
  if (kind === 'use' && 'partyId' in holder) return null;
  if (kind === 'recover' && ('partyId' in holder || value.transfer !== undefined || Object.keys(purse).length > 0 || !list.every((item) => 'ref' in item && item.quantity > 0))) return null;
  if (kind === 'text' && ('partyId' in holder || Object.keys(purse).length > 0 || !list.every((item) => 'name' in item && item.condition === undefined))) return null;
  if (kind === 'replace' && !(Object.keys(purse).length === 0 && isExchangeOfOne(list))) return null;
  let transfer: Record<string, TransferLine> | undefined;
  if (value.transfer !== undefined) {
    // The storage side of a transfer lists the characters; both sides of a trade list each other
    const parsed = parseTransfer(value.transfer);
    if (!parsed || kind === undefined || kind === 'exchange' || kind === 'text' || kind === 'replace' || kind === 'ask' || kind === 'answer' || ('partyId' in holder) === (kind === 'trade')) return null;
    transfer = parsed;
  }
  if (kind === 'trade' && (!transfer || Object.keys(transfer).length !== 2)) return null;
  let offers: Record<string, TransferLine> | undefined;
  if (value.offers !== undefined) {
    const parsed = kind === 'trade' ? parseTransfer(value.offers) : null;
    if (!parsed || Object.values(parsed).some((line) => line.items.some(onlyMarked))) return null;
    offers = parsed;
  }
  let shop: ShopTradeRef | undefined;
  if (value.shop !== undefined || kind === 'shop') {
    const parsed = kind === 'shop' && !transfer && 'characterId' in holder ? parseShopTradeRef(value.shop) : null;
    if (!parsed) return null;
    shop = parsed;
  }
  let gift: GiftRef | undefined;
  if (value.gift !== undefined || kind === 'gift') {
    const parsed = kind === 'gift' && !transfer && 'characterId' in holder ? parseGiftRef(value.gift) : null;
    if (!parsed) return null;
    gift = parsed;
  }
  const asked = parseRequest(value, kind, holder, purse, list);
  if (!asked) return null;
  return {
    v: INVENTORY_VERSION,
    id,
    ...holder,
    coins: purse,
    items: list,
    reason,
    ...(kind ? { kind: kind as ChangeKind } : {}),
    ...(transfer ? { transfer } : {}),
    ...(offers ? { offers } : {}),
    ...(shop ? { shop } : {}),
    ...(gift ? { gift } : {}),
    ...asked,
  };
}

/** Without the details of a text item, which its mark names */
function bareItem(item: ItemChange): ItemChange {
  if ('ref' in item) return item;
  const mark = textMark(item);
  const { text: _text, image: _image, mark: _mark, ...rest } = item;
  return { ...rest, ...(mark ? { mark } : {}) };
}

/**
 * Lines of a transfer for display: they name text items only by their mark
 * (`bareItem`), so descriptions and pictures come from `known`, the items of
 * the holder and its entries. A mark nobody knows stays, without a text.
 */
export function withKnownDetails(items: readonly ItemChange[], known: readonly ItemChange[]): ItemChange[] {
  return items.map((item) => {
    if ('ref' in item || !item.mark || item.text || item.image) return item;
    const source = known.find((other) => 'name' in other && (other.text || other.image) && itemKey(other) === itemKey(item));
    return source ? { ...piecesOf(source, item.quantity), name: item.name } : item;
  });
}

/**
 * A change as stored: version 2, without read-only fields. Details of text
 * items stand only on pieces that come and in offers, never twice in the
 * list of the other side.
 */
export function toStoredChange(change: InventoryChange): InventoryChange {
  const { legacyCopper: _legacy, ...stored } = change;
  return {
    ...stored,
    items: stored.items.map((item) => (item.quantity > 0 ? item : bareItem(item))),
    ...(stored.transfer ? { transfer: Object.fromEntries(Object.entries(stored.transfer).map(([id, line]) => [id, { ...line, items: line.items.map(bareItem) }])) } : {}),
  };
}

/** Who wrote a change, as the server recorded it */
export type ChangeAuthor = 'dm' | 'owner' | 'leader';

const signsOf = (line: TransferLine) => [...Object.values(line.coins), ...line.items.map((item) => item.quantity)];
const onlyGains = (line: TransferLine) => signsOf(line).every((value) => value >= 0);
const onlyLosses = (line: TransferLine) => signsOf(line).every((value) => value <= 0);

/** Sums lines: coins per kind, items per rules item or free-text name */
export function sumLines(lines: readonly TransferLine[]): TransferLine {
  const coins = addPurses(...lines.map((line) => line.coins));
  const items = new Map<string, ItemChange>();
  for (const line of lines) {
    for (const item of line.items) {
      const key = itemKey(item);
      const current = items.get(key);
      // The line that writes the details out stands for both
      const full = current && Object.keys(textDetails(current)).length > 0 ? current : item;
      items.set(key, { ...full, quantity: (current?.quantity ?? 0) + item.quantity });
    }
  }
  return { coins, items: [...items.values()].filter((item) => item.quantity !== 0) };
}

/** Whether two lines hold the same coins and items */
export function sameLine(a: TransferLine, b: TransferLine): boolean {
  const difference = sumLines([a, { coins: Object.fromEntries(Object.entries(b.coins).map(([key, count]) => [key, -count])), items: b.items.map((item) => ({ ...item, quantity: -item.quantity })) }]);
  return Object.keys(difference.coins).length === 0 && difference.items.length === 0;
}

const EMPTY_LINE: TransferLine = { coins: {}, items: [] };
export const isEmptyLine = (line: TransferLine) => sameLine(line, EMPTY_LINE);

/**
 * The storage side moves exactly the opposite of what the characters get,
 * and every character line points the way of the transfer
 */
function balanced(change: InventoryChange, characters: 'gain' | 'lose'): boolean {
  const lines = Object.values(change.transfer ?? {});
  if (lines.length === 0 || isEmptyLine(change)) return false;
  if (!lines.every((line) => !isEmptyLine(line) && (characters === 'gain' ? onlyGains(line) : onlyLosses(line)))) return false;
  return isEmptyLine(sumLines([change, ...lines]));
}

/**
 * A trade lists both characters' lines: what one gives the other gets, and
 * the entry's own change is its character's line
 */
function tradeBalanced(change: InventoryChange): boolean {
  const transfer = change.transfer ?? {};
  const lines = Object.values(transfer);
  const own = change.characterId ? transfer[change.characterId] : undefined;
  if (!(lines.length === 2 && !!own && sameLine(change, own) && (change.offers !== undefined || !lines.some(isEmptyLine)) && isEmptyLine(sumLines(lines)))) return false;
  // Without offers: a gift, or a one-step trade stored before negotiations; both keep counting
  if (!change.offers) return true;
  // Each side's net line is what the other side offers minus its own offer
  const ids = Object.keys(transfer);
  const offers = change.offers;
  if (Object.keys(offers).length !== 2 || !ids.every((id) => offers[id] && onlyGains(offers[id]))) return false;
  return ids.every((id) => {
    const other = ids.find((candidate) => candidate !== id)!;
    return sameLine(transfer[id], sumLines([offers[other], negateLine(offers[id])]));
  });
}

/** A gift entry of a character as its owner sees it (phase M6) */
export interface GiftBooking extends GiftRef {
  line: TransferLine;
  /** A DM browser declined it; it counts for nobody */
  declined: boolean;
}

/**
 * Owed gifts the owner's browser still books: with coins or items, no
 * booking that counts or waits, and none declined with the same lines (a
 * declined booking is booked again only when the build owes something else).
 */
export function giftsToBook<T extends GiftRef & { coins: Readonly<Purse>; items: readonly { ref: string; quantity: number }[] }>(owed: readonly T[], booked: readonly GiftBooking[]): T[] {
  return owed.filter((gift) => {
    const line: TransferLine = { coins: { ...gift.coins }, items: gift.items.map((item) => ({ ...item })) };
    if (isEmptyLine(line)) return false;
    const same = booked.filter((booking) => booking.key === gift.key && booking.level === gift.level);
    return !same.some((booking) => !booking.declined || sameLine(booking.line, line));
  });
}

/** The line with every count negated */
export const negateLine = (line: TransferLine): TransferLine => ({
  coins: Object.fromEntries(Object.entries(line.coins).map(([coin, count]) => [coin, -count])),
  items: line.items.map((item) => ({ ...item, quantity: -item.quantity })),
});

/** The lines of a trade: what each character gives away (positive counts) and what it gets */
export function tradeSides(change: InventoryChange): { gets: TransferLine; gives: TransferLine } {
  const gets: TransferLine = { coins: {}, items: [] };
  const gives: TransferLine = { coins: {}, items: [] };
  for (const [coin, count] of Object.entries(change.coins)) {
    if (count > 0) gets.coins[coin] = count;
    else if (count < 0) gives.coins[coin] = -count;
  }
  for (const item of change.items) (item.quantity > 0 ? gets : gives).items.push({ ...item, quantity: Math.abs(item.quantity) });
  return { gets, gives };
}

/** The other character of a trade */
export const tradePartner = (change: InventoryChange): string | null =>
  Object.keys(change.transfer ?? {}).find((id) => id !== change.characterId) ?? null;

/**
 * Whether a change counts for its author. DM roles change anything. The
 * server records who wrote it; the client checks what it may do:
 * owners exchange coins at equal value, deposit from their character and
 * receive approved withdrawals; leaders hand out from the storage. A
 * storage side must balance the characters' side it lists.
 */
/**
 * A condition change: coins only paid (material, change back allowed within a
 * currency that loses value overall), stages on every line, each item adds
 * up to zero; without items it only pays material (a failed repair).
 */
function conditionBalanced(change: InventoryChange, book: CurrencyBook): boolean {
  if (change.transfer) return false;
  const byCurrency = new Map<string, Purse>();
  for (const [key, count] of Object.entries(change.coins)) {
    const parts = splitCoinKey(key);
    const currency = parts ? currencyOf(book, parts.currencyId) : null;
    if (!parts || !currency) return false;
    byCurrency.set(currency.id, { ...(byCurrency.get(currency.id) ?? {}), [key]: count });
  }
  for (const [id, purse] of byCurrency) if (purseValue(purse, currencyOf(book, id)!) >= 0) return false;
  if (change.items.length === 0) return byCurrency.size > 0;
  // Stage moves of one item balance out; other items may only be used up (repair materials)
  const lines = new Map<string, number[]>();
  for (const item of change.items) {
    if (!('ref' in item) || !item.condition) return false;
    lines.set(item.ref, [...(lines.get(item.ref) ?? []), item.quantity]);
  }
  return [...lines.values()].every((quantities) => quantities.reduce((sum, quantity) => sum + quantity, 0) === 0 || quantities.every((quantity) => quantity < 0));
}

/**
 * Whether an owner's condition entry may move items between stages (audit
 * WP-05, F-A9c-2). Entries that only use up material always may. Stage
 * moves need item conditions on. Moves to a worse stage (wear) always count,
 * so a later switch to manual wear keeps the wear already booked. Moves to a
 * better stage need a DM role's decision (a request), or automatic wear, and
 * then end at the default stage, as repairs do.
 */
export function conditionMoveAllowed(change: InventoryChange, settings: ConditionSettings | null, decided: boolean): boolean {
  const byRef = new Map<string, ItemChange[]>();
  for (const item of change.items) if ('ref' in item) byRef.set(item.ref, [...(byRef.get(item.ref) ?? []), item]);
  const moves = [...byRef.values()].filter((lines) => lines.some((line) => line.quantity > 0));
  if (moves.length === 0) return true;
  const stages = activeStages(settings);
  if (stages.length === 0) return false;
  if (decided) return true;
  const indexOf = (condition: string | undefined) => stages.indexOf(stageOf(stages, condition)!);
  const fallback = defaultStage(stages);
  const cap = fallback ? stages.indexOf(fallback) : 0;
  const automatic = settings?.wear === 'automatic';
  return moves.every((lines) => {
    const from = Math.min(...lines.filter((line) => line.quantity < 0).map((line) => indexOf(line.condition)));
    // Stages are listed from the best, so a higher index is a worse stage
    return lines.filter((line) => line.quantity > 0).every((line) => {
      const to = indexOf(line.condition);
      return to >= from || (automatic && to >= cap);
    });
  });
}

export function changeAllowed(change: InventoryChange, author: ChangeAuthor, book: CurrencyBook): boolean {
  // A wish, whatever became of it: only the answer gives something
  if (change.kind === 'ask') return false;
  if (author === 'dm') return true;
  if (change.legacyCopper !== undefined) return false;
  const party = change.partyId !== undefined;
  switch (change.kind) {
    case 'exchange':
      return author === 'owner' && !party && change.items.length === 0 && isEvenExchange(change.coins, book);
    case 'deposit':
      return author === 'owner' && (party ? onlyGains(change) && balanced(change, 'lose') && Object.keys(change.transfer ?? {}).length === 1 : onlyLosses(change));
    case 'withdrawal':
      return author === 'owner' && (party ? onlyLosses(change) && balanced(change, 'gain') && Object.keys(change.transfer ?? {}).length === 1 : onlyGains(change));
    case 'leader':
      return author === 'leader' && (party ? onlyLosses(change) && balanced(change, 'gain') : onlyGains(change));
    case 'trade':
      return author === 'owner' && !party && tradeBalanced(change);
    case 'condition':
      return author === 'owner' && !party && conditionBalanced(change, book);
    case 'use':
      // Consumables used up: items only, every count a loss
      return author === 'owner' && !party && !change.transfer && Object.keys(change.coins).length === 0 && change.items.length > 0 && onlyLosses(change);
    case 'recover':
      // The parser already holds it to rules items that come; `applyInventoryChanges` knows how many may
      return author === 'owner' && !party;
    case 'text':
      // The parser already holds it to names without coins or stages; losses count only while they are held (`strict`)
      return author === 'owner' && !party && !change.transfer && change.items.length > 0;
    case 'shop':
      // Always pending until a DM role books it after checking it against the shop
      return author === 'owner' && !party && change.shop !== undefined && !change.transfer;
    case 'gift':
      // Only gains; a DM browser checks them against the approved build before they count
      return author === 'owner' && !party && change.gift !== undefined && !change.transfer && onlyGains(change);
    default:
      return false;
  }
}

/**
 * Copper pieces as gold, silver and copper (SRD prices are in gold); other
 * coins only when the campaign archived one of those.
 */
export function copperToCoins(copper: number, book: CurrencyBook): Purse {
  const standard = currencyOf(book, STANDARD_CURRENCY) ?? defaultCurrencyBook().currencies[0];
  // Starting wealth reads as gold, silver and copper, as in the rules
  const plain = { ...standard, coins: standard.coins.filter((coin) => ['gp', 'sp', 'cp'].includes(coin.id)) };
  return plain.coins.some((coin) => coin.value === 1 && !coin.archived) ? largestCoins(copper, plain) : largestCoins(copper, standard);
}

/** Adds coins without letting any kind drop below zero */
function addClamped(held: Purse, change: Purse): Purse {
  const next: Purse = { ...held };
  for (const [key, count] of Object.entries(change)) {
    const value = Math.min(INVENTORY_LIMITS.coins, Math.max(0, (next[key] ?? 0) + count));
    if (value === 0) delete next[key];
    else next[key] = value;
  }
  return next;
}

/** Lines get the default stage while item conditions are on; without them conditions are dropped */
export const withDefaultCondition =
  (defaultCondition: string | null) =>
  <T extends HeldItem | ItemChange>(item: T): T => {
    const { condition, ...rest } = item;
    return (defaultCondition ? { ...rest, condition: condition ?? defaultCondition } : rest) as T;
  };

/** Whether a member's text entry would leave more different text items than allowed (taking away always works) */
function tooManyTexts(lines: ReadonlyMap<string, HeldItem>, change: InventoryChange, defaultCondition: string | null): boolean {
  if (change.kind !== 'text' || !change.items.some((item) => item.quantity > 0)) return false;
  const after = new Map([...lines].filter(([, line]) => 'name' in line).map(([key, line]) => [key, line.quantity]));
  const stage = withDefaultCondition(defaultCondition);
  for (const raw of change.items) {
    const key = itemKey(stage(raw));
    after.set(key, (after.get(key) ?? 0) + raw.quantity);
  }
  return [...after.values()].filter((quantity) => quantity > 0).length > INVENTORY_LIMITS.textItems;
}

/** Whether the holder holds every coin and item the change takes, counted over the whole change */
function covered(coins: Purse, lines: ReadonlyMap<string, HeldItem>, change: InventoryChange, defaultCondition: string | null): boolean {
  if ((change.legacyCopper ?? 0) < 0) return false;
  for (const [key, count] of Object.entries(change.coins)) if ((coins[key] ?? 0) + count < 0) return false;
  const stage = withDefaultCondition(defaultCondition);
  const after = new Map<string, number>();
  for (const raw of change.items) {
    const key = itemKey(stage(raw));
    after.set(key, (after.get(key) ?? lines.get(key)?.quantity ?? 0) + raw.quantity);
  }
  return [...after.values()].every((quantity) => quantity >= 0);
}

function piecesByRef({ items }: InventoryChange): Map<string, number> {
  const pieces = new Map<string, number>();
  for (const item of items) if ('ref' in item) pieces.set(item.ref, (pieces.get(item.ref) ?? 0) + item.quantity);
  return pieces;
}

/**
 * What a member finds again: at most half of what they used up of each item
 * (SRD, Ammunition). More than that is cut, never dropped as a whole: a shot
 * taken back afterwards must not take the found pieces with it.
 */
function foundAgain(usedUp: ReadonlyMap<string, number>, change: InventoryChange): ItemChange[] {
  const room = new Map([...piecesByRef(change).keys()].map((ref) => [ref, Math.floor((usedUp.get(ref) ?? 0) / 2)]));
  return change.items.flatMap((item) => {
    if (!('ref' in item)) return [];
    const quantity = Math.min(item.quantity, room.get(item.ref) ?? 0);
    room.set(item.ref, (room.get(item.ref) ?? 0) - quantity);
    return quantity > 0 ? [{ ...item, quantity }] : [];
  });
}

/** Whether holdings (from `applyInventoryChanges` with the same default stage) cover everything a change takes */
export function holdingsCover(holdings: Holdings, change: InventoryChange, defaultCondition: string | null = null): boolean {
  const lines = new Map(holdings.items.map((item) => [itemKey(item), item]));
  return covered(holdings.coins, lines, change, defaultCondition);
}

/** Takes pieces of a name: first those without details, then the others in order */
function takeByName(lines: Map<string, HeldItem>, taken: ItemChange & { name: string }): void {
  let left = -taken.quantity;
  const name = taken.name.toLocaleLowerCase();
  const same = [...lines].filter(([, line]) => 'name' in line && line.name.toLocaleLowerCase() === name && (line.condition ?? null) === (taken.condition ?? null));
  same.sort(([, a], [, b]) => Number(textMark(a) !== '') - Number(textMark(b) !== ''));
  for (const [key, line] of same) {
    const count = Math.min(left, line.quantity);
    if (count === line.quantity) lines.delete(key);
    else lines.set(key, { ...line, quantity: line.quantity - count });
    left -= count;
    if (left === 0) return;
  }
}

/**
 * The inventory after the changes, in order: the starting equipment of the
 * sheet (its coins as the largest SRD coins) plus every change of the
 * character. Changes with the same `countingId` count once. Coins and quantities
 * never drop below zero; a line at zero goes. A `strict` change that takes
 * more than the holder holds at that point, or brings more different text
 * items than allowed, is skipped as a whole; one that picks up more than half
 * of what was used up counts with that half, and is skipped when that is
 * nothing. `skipped` collects their counting ids.
 *
 * `defaultCondition`: with item conditions on, the stage of lines without
 * one (starting equipment, entries from before phase L); lines then carry
 * their condition. Without it conditions are ignored and lines merge.
 */
export function applyInventoryChanges(
  base: { items: readonly InventoryEntry[]; coins: number },
  changes: readonly CountedChange[],
  book: CurrencyBook = defaultCurrencyBook(),
  defaultCondition: string | null = null,
  skipped?: Set<string>,
): Holdings {
  const lines = new Map<string, HeldItem>();
  const withCondition = withDefaultCondition(defaultCondition);
  for (const entry of base.items) {
    const line = withCondition<HeldItem>({ ref: entry.item, quantity: entry.quantity });
    const key = itemKey(line);
    const current = lines.get(key);
    lines.set(key, { ...line, quantity: (current?.quantity ?? 0) + entry.quantity });
  }
  let coins: Purse = copperToCoins(base.coins, book);
  const seen = new Set<string>();
  // What members used up and may pick up in part. Any item counts: whoever says what they use up could as well not say it
  const usedUp = new Map<string, number>();
  for (const change of changes) {
    const id = countingId(change);
    if (seen.has(id)) continue;
    seen.add(id);
    const legacy = change.legacyCopper ?? 0;
    if (legacy > 0) coins = addPurses(coins, copperToCoins(legacy, book));
    if (legacy < 0) {
      const taken = takeFromPurse(coins, copperToCoins(-legacy, book), book);
      coins = taken ? addPurses(coins, taken) : Object.fromEntries(Object.entries(coins).filter(([key]) => !key.startsWith(`${STANDARD_CURRENCY}:`)));
    }
    const items = change.kind === 'recover' ? foundAgain(usedUp, change) : change.items;
    if ((change.strict && (!covered(coins, lines, change, defaultCondition) || tooManyTexts(lines, change, defaultCondition))) || (change.kind === 'recover' && items.length === 0)) {
      skipped?.add(id);
      // Taking an exchange back has a fixed id; it may be tried again once the item is there
      if (change.kind === 'replace') seen.delete(id);
      continue;
    }
    skipped?.delete(id);
    if (change.kind === 'use') for (const [ref, count] of piecesByRef(change)) usedUp.set(ref, (usedUp.get(ref) ?? 0) - count);
    if (change.kind === 'recover') for (const item of items) if ('ref' in item) usedUp.delete(item.ref);
    coins = addClamped(coins, change.coins);
    for (const raw of items) {
      const item = withCondition(raw);
      // A DM who types a name takes from the items of that name, whatever their details
      if (!change.strict && 'name' in item && item.quantity < 0 && !textMark(item)) {
        takeByName(lines, item);
        continue;
      }
      const key = itemKey(item);
      const current = lines.get(key);
      const quantity = Math.max(0, (current?.quantity ?? 0) + item.quantity);
      const stage = item.condition ? { condition: item.condition } : {};
      if (quantity === 0) lines.delete(key);
      else if ('ref' in item) lines.set(key, { ref: item.ref, quantity, ...stage });
      else {
        // The same key means the same details
        const held = current && 'name' in current ? current : item;
        lines.set(key, { name: held.name, quantity, ...textDetails(held), ...stage });
      }
    }
  }
  return { coins, items: [...lines.values()] };
}

/** Whether the role may create free-text items under the campaign rule */
export const mayCreateFreeText = (rule: FreeTextItemRule, isDm: boolean) => isDm || rule === 'everyone';
