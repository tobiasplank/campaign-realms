/**
 * Shops (phase H, plan 20261212_plan_alpha_launch section 15): payloads of
 * campaign content of kind 'shop' and 'shop_secret' and their strict
 * parsers.
 *
 * - The shop row holds what customers may know: name, location (world
 *   node), merchant, price factor, buyback factor, discounts and surcharges,
 *   haggling rules and the stock with quantities and conditions. Its
 *   visibility is 'party', 'gm' (a hidden shop) or 'selected' with an
 *   audience of parties and characters (like wiki entries).
 * - The secret row (always 'gm') holds the merchant's cash, DM notes and the
 *   shop journal: every booked, declined and undone trade.
 */
import { isAudienceKey } from '../wiki/doc';
import { UUID } from '../validate';

export const SHOP_VERSION = 1;

/** Item categories discounts and surcharges can target */
export const SHOP_CATEGORIES = ['weapon', 'armor', 'tool', 'magic', 'gear'] as const;
export type ShopCategory = (typeof SHOP_CATEGORIES)[number];

export const SHOP_LIMITS = {
  name: 120,
  description: 4000,
  merchant: 120,
  note: 200,
  adjustments: 60,
  stock: 300,
  journal: 200,
  tradeLines: 60,
  notes: 20000,
  quantity: 100_000,
  price: 100_000_000,
  cash: 1_000_000_000,
  factor: { min: 10, max: 1000 },
  buyback: { min: 0, max: 100 },
  adjustment: { min: -90, max: 300 },
  dc: { min: 1, max: 40 },
} as const;

export const DEFAULT_SHOP_FACTOR = 100;
/** Merchants buy at half the price (decision of 12.12.) */
export const DEFAULT_BUYBACK = 50;
export const DEFAULT_HAGGLE_DC = 15;

export type AdjustmentTarget =
  | { kind: 'category'; category: ShopCategory }
  | { kind: 'item'; ref: string }
  | { kind: 'party'; id: string }
  | { kind: 'character'; id: string };

/** A discount (negative) or surcharge (positive) in percent */
export interface ShopAdjustment {
  id: string;
  target: AdjustmentTarget;
  percent: number;
  /**
   * Why (guild members, bad blood). Shops saved before audit WP-14 carry it
   * here, readable by every customer; saves move it to the secret row
   * (`ShopSecretPayload.adjustmentNotes`).
   */
  note?: string;
}

export interface StockLine {
  id: string;
  /** `srd:<slug>` or `campaign:<id>` item reference */
  ref: string;
  /** Item condition stage id (phase L), optional */
  condition?: string;
  /** Pieces in stock; null for unlimited */
  quantity: number | null;
  /** Base price per piece in copper instead of the item's price */
  price?: number;
  /**
   * Campaign items: name and category as the DM stocked them, for customers
   * who can't open the item itself (the price is stored in `price`)
   */
  name?: string;
  category?: ShopCategory;
}

export interface ShopPayload {
  v: 1;
  name: string;
  description: string;
  /** Where the shop is (world node); travelling merchants move */
  worldId: string | null;
  /** The merchant: a person of the world register or a free name */
  merchant: { worldId: string | null; name: string };
  /** Closed shops show their stock but don't trade */
  open: boolean;
  /** Price factor in percent (90 cheap, 150 expensive) */
  factor: number;
  /** What the merchant pays for goods, in percent of the price; 0 buys nothing */
  buyback: number;
  adjustments: ShopAdjustment[];
  haggle: { enabled: boolean; dc: number };
  stock: StockLine[];
  /** Readers when the row is 'selected' (wiki audience key) */
  audience?: string;
}

export const TRADE_STATUSES = ['booked', 'declined', 'undone'] as const;
export type TradeStatus = (typeof TRADE_STATUSES)[number];

export const DECLINE_REASONS = ['closed', 'unknown-line', 'out-of-stock', 'not-for-sale', 'not-buying', 'haggle', 'price', 'cash', 'invalid', 'not-held', 'dm-declined'] as const;
export type DeclineReason = (typeof DECLINE_REASONS)[number];

export interface TradeLine {
  ref: string;
  condition?: string;
  quantity: number;
  /** Copper per piece after every factor */
  price: number;
  /** The stock line a purchase came from */
  stockId?: string;
}

/** One trade in the shop journal */
export interface ShopEvent {
  /** Distribution id of the ledger request */
  id: string;
  at: string;
  characterId: string;
  status: TradeStatus;
  bought: TradeLine[];
  sold: TradeLine[];
  /** Copper the character paid; negative when it got money */
  total: number;
  reason?: DeclineReason;
}

export interface ShopSecretPayload {
  v: 1;
  shopId: string;
  /** Merchant's cash in copper; null for unlimited */
  cash: number | null;
  notes: string;
  journal: ShopEvent[];
  /**
   * Default stock (phase H2): what "Restock" fills the stock up to. DM only,
   * so customers don't see what the merchant plans to bring in.
   */
  baseStock?: BaseStockLine[];
  /** Reasons of the price adjustments by adjustment id (DM only) */
  adjustmentNotes?: Record<string, string>;
}

/** A default stock line: matched to the stock by item and condition */
export type BaseStockLine = Omit<StockLine, 'id' | 'quantity'> & { quantity: number };

export const baseStockKey = (line: { ref: string; condition?: string }): string => `${line.ref}|${line.condition ?? ''}`;

export const ITEM_REF = /^(srd|campaign):\S{1,200}$/;
const STAGE_ID = /^[a-z0-9_-]{1,40}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/;

type Unknown = Record<string, unknown>;
const isObject = (value: unknown): value is Unknown => typeof value === 'object' && value !== null && !Array.isArray(value);
const hasOnly = (record: Unknown, keys: readonly string[]) => Object.keys(record).every((key) => keys.includes(key));
const text = (value: unknown, max: number): string | null => (typeof value === 'string' && value.trim().length <= max ? value.trim() : null);
const int = (value: unknown, min: number, max: number): number | null => (Number.isInteger(value) && (value as number) >= min && (value as number) <= max ? (value as number) : null);
const uuid = (value: unknown): string | null => (typeof value === 'string' && UUID.test(value) ? value.toLowerCase() : null);
const nullableUuid = (value: unknown): string | null | undefined => (value === null ? null : (uuid(value) ?? undefined));
const stage = (value: unknown): string | null | undefined => (value === undefined ? undefined : typeof value === 'string' && STAGE_ID.test(value) ? value : null);

function parseTarget(value: unknown): AdjustmentTarget | null {
  if (!isObject(value)) return null;
  switch (value.kind) {
    case 'category':
      return hasOnly(value, ['kind', 'category']) && (SHOP_CATEGORIES as readonly unknown[]).includes(value.category) ? { kind: 'category', category: value.category as ShopCategory } : null;
    case 'item':
      return hasOnly(value, ['kind', 'ref']) && typeof value.ref === 'string' && ITEM_REF.test(value.ref) ? { kind: 'item', ref: value.ref } : null;
    case 'party':
    case 'character': {
      const id = uuid(value.id);
      return hasOnly(value, ['kind', 'id']) && id ? { kind: value.kind, id } : null;
    }
    default:
      return null;
  }
}

function parseAdjustments(value: unknown): ShopAdjustment[] | null {
  if (!Array.isArray(value) || value.length > SHOP_LIMITS.adjustments) return null;
  const result: ShopAdjustment[] = [];
  for (const item of value) {
    if (!isObject(item) || !hasOnly(item, ['id', 'target', 'percent', 'note'])) return null;
    const id = uuid(item.id);
    const target = parseTarget(item.target);
    const percent = int(item.percent, SHOP_LIMITS.adjustment.min, SHOP_LIMITS.adjustment.max);
    const note = item.note === undefined ? '' : text(item.note, SHOP_LIMITS.note);
    if (!id || !target || percent === null || note === null) return null;
    result.push({ id, target, percent, ...(note ? { note } : {}) });
  }
  return result;
}

function parseBaseStock(value: unknown): BaseStockLine[] | null {
  if (!Array.isArray(value) || value.length > SHOP_LIMITS.stock) return null;
  const withIds = value.map((item, index) => (isObject(item) ? { ...item, id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}` } : item));
  const lines = parseStock(withIds);
  if (!lines) return null;
  const seen = new Set<string>();
  const result: BaseStockLine[] = [];
  for (const { id: _id, ...line } of lines) {
    if (line.quantity === null || seen.has(baseStockKey(line))) return null;
    seen.add(baseStockKey(line));
    result.push({ ...line, quantity: line.quantity });
  }
  return result;
}

function parseStock(value: unknown): StockLine[] | null {
  if (!Array.isArray(value) || value.length > SHOP_LIMITS.stock) return null;
  const result: StockLine[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (!isObject(item) || !hasOnly(item, ['id', 'ref', 'condition', 'quantity', 'price', 'name', 'category'])) return null;
    const id = uuid(item.id);
    const condition = stage(item.condition);
    const quantity = item.quantity === null ? null : int(item.quantity, 0, SHOP_LIMITS.quantity);
    const price = item.price === undefined ? undefined : int(item.price, 0, SHOP_LIMITS.price);
    const name = item.name === undefined ? undefined : text(item.name, SHOP_LIMITS.name);
    const category = item.category === undefined ? undefined : (SHOP_CATEGORIES as readonly unknown[]).includes(item.category) ? (item.category as ShopCategory) : null;
    if (!id || seen.has(id) || typeof item.ref !== 'string' || !ITEM_REF.test(item.ref) || condition === null || (item.quantity !== null && quantity === null) || price === null || name === null || category === null) return null;
    seen.add(id);
    result.push({
      id,
      ref: item.ref,
      ...(condition ? { condition } : {}),
      quantity,
      ...(price !== undefined ? { price } : {}),
      ...(name ? { name } : {}),
      ...(category ? { category } : {}),
    });
  }
  return result;
}

const SHOP_KEYS = ['v', 'name', 'description', 'worldId', 'merchant', 'open', 'factor', 'buyback', 'adjustments', 'haggle', 'stock', 'audience'];

export function parseShop(value: unknown): ShopPayload | null {
  if (!isObject(value) || value.v !== SHOP_VERSION || !hasOnly(value, SHOP_KEYS)) return null;
  const name = text(value.name, SHOP_LIMITS.name);
  const description = text(value.description, SHOP_LIMITS.description);
  const worldId = nullableUuid(value.worldId);
  if (!name || description === null || worldId === undefined || typeof value.open !== 'boolean') return null;
  if (!isObject(value.merchant) || !hasOnly(value.merchant, ['worldId', 'name'])) return null;
  const merchantWorld = nullableUuid(value.merchant.worldId);
  const merchantName = text(value.merchant.name, SHOP_LIMITS.merchant);
  const factor = int(value.factor, SHOP_LIMITS.factor.min, SHOP_LIMITS.factor.max);
  const buyback = int(value.buyback, SHOP_LIMITS.buyback.min, SHOP_LIMITS.buyback.max);
  if (merchantWorld === undefined || merchantName === null || factor === null || buyback === null) return null;
  if (!isObject(value.haggle) || !hasOnly(value.haggle, ['enabled', 'dc']) || typeof value.haggle.enabled !== 'boolean') return null;
  const dc = int(value.haggle.dc, SHOP_LIMITS.dc.min, SHOP_LIMITS.dc.max);
  const adjustments = parseAdjustments(value.adjustments);
  const stock = parseStock(value.stock);
  if (dc === null || !adjustments || !stock) return null;
  if (value.audience !== undefined && !isAudienceKey(value.audience)) return null;
  return {
    v: SHOP_VERSION,
    name,
    description,
    worldId,
    merchant: { worldId: merchantWorld, name: merchantName },
    open: value.open,
    factor,
    buyback,
    adjustments,
    haggle: { enabled: value.haggle.enabled, dc },
    stock,
    ...(value.audience !== undefined ? { audience: value.audience as string } : {}),
  };
}

export function parseTradeLines(value: unknown): TradeLine[] | null {
  if (!Array.isArray(value) || value.length > SHOP_LIMITS.tradeLines) return null;
  const result: TradeLine[] = [];
  for (const item of value) {
    if (!isObject(item) || !hasOnly(item, ['ref', 'condition', 'quantity', 'price', 'stockId'])) return null;
    const condition = stage(item.condition);
    const quantity = int(item.quantity, 1, SHOP_LIMITS.quantity);
    const price = int(item.price, 0, SHOP_LIMITS.price);
    const stockId = item.stockId === undefined ? undefined : uuid(item.stockId);
    if (typeof item.ref !== 'string' || !ITEM_REF.test(item.ref) || condition === null || quantity === null || price === null || stockId === null) return null;
    result.push({ ref: item.ref, ...(condition ? { condition } : {}), quantity, price, ...(stockId ? { stockId } : {}) });
  }
  return result;
}

function parseEvent(value: unknown): ShopEvent | null {
  if (!isObject(value) || !hasOnly(value, ['id', 'at', 'characterId', 'status', 'bought', 'sold', 'total', 'reason'])) return null;
  const id = uuid(value.id);
  const characterId = uuid(value.characterId);
  const bought = parseTradeLines(value.bought);
  const sold = parseTradeLines(value.sold);
  const total = int(value.total, -SHOP_LIMITS.cash, SHOP_LIMITS.cash);
  if (!id || !characterId || typeof value.at !== 'string' || !ISO.test(value.at) || !bought || !sold || total === null) return null;
  if (!(TRADE_STATUSES as readonly unknown[]).includes(value.status)) return null;
  if (value.reason !== undefined && !(DECLINE_REASONS as readonly unknown[]).includes(value.reason)) return null;
  return { id, at: value.at, characterId, status: value.status as TradeStatus, bought, sold, total, ...(value.reason !== undefined ? { reason: value.reason as DeclineReason } : {}) };
}

function parseAdjustmentNotes(value: unknown): Record<string, string> | null {
  if (!isObject(value) || Object.keys(value).length > SHOP_LIMITS.adjustments) return null;
  const notes: Record<string, string> = {};
  for (const [id, note] of Object.entries(value)) {
    const clean = text(note, SHOP_LIMITS.note);
    if (!uuid(id) || !clean) return null;
    notes[id] = clean;
  }
  return notes;
}

/** Splits the reasons off the adjustments: the shop row keeps target and percent, the secret row the reasons */
export function splitAdjustmentNotes(adjustments: ShopAdjustment[]): { adjustments: ShopAdjustment[]; notes: Record<string, string> } {
  const notes: Record<string, string> = {};
  const stripped = adjustments.map(({ note, ...rest }) => {
    if (note) notes[rest.id] = note;
    return rest;
  });
  return { adjustments: stripped, notes };
}

export function parseShopSecret(value: unknown): ShopSecretPayload | null {
  if (!isObject(value) || value.v !== SHOP_VERSION || !hasOnly(value, ['v', 'shopId', 'cash', 'notes', 'journal', 'baseStock', 'adjustmentNotes'])) return null;
  const shopId = uuid(value.shopId);
  const cash = value.cash === null ? null : int(value.cash, 0, SHOP_LIMITS.cash);
  const notes = text(value.notes, SHOP_LIMITS.notes);
  if (!shopId || (value.cash !== null && cash === null) || notes === null || !Array.isArray(value.journal) || value.journal.length > SHOP_LIMITS.journal) return null;
  const journal: ShopEvent[] = [];
  for (const item of value.journal) {
    const event = parseEvent(item);
    if (!event) return null;
    journal.push(event);
  }
  const baseStock = value.baseStock === undefined ? undefined : parseBaseStock(value.baseStock);
  if (baseStock === null) return null;
  const adjustmentNotes = value.adjustmentNotes === undefined ? {} : parseAdjustmentNotes(value.adjustmentNotes);
  if (adjustmentNotes === null) return null;
  return {
    v: SHOP_VERSION,
    shopId,
    cash,
    notes,
    journal,
    ...(baseStock && baseStock.length > 0 ? { baseStock } : {}),
    ...(Object.keys(adjustmentNotes).length > 0 ? { adjustmentNotes } : {}),
  };
}

export const emptyShop = (name = ''): ShopPayload => ({
  v: SHOP_VERSION,
  name,
  description: '',
  worldId: null,
  merchant: { worldId: null, name: '' },
  open: true,
  factor: DEFAULT_SHOP_FACTOR,
  buyback: DEFAULT_BUYBACK,
  adjustments: [],
  haggle: { enabled: false, dc: DEFAULT_HAGGLE_DC },
  stock: [],
});

export const emptyShopSecret = (shopId: string): ShopSecretPayload => ({ v: SHOP_VERSION, shopId, cash: null, notes: '', journal: [] });

/** Adds an event to the journal; the oldest fall out at the limit */
export function addJournalEvent(secret: ShopSecretPayload, event: ShopEvent): ShopSecretPayload {
  const journal = [event, ...secret.journal.filter((entry) => entry.id !== event.id)].slice(0, SHOP_LIMITS.journal);
  return { ...secret, journal };
}
