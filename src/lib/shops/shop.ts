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
 * - Shop types (plan 20261217_plan_item_quality_and_shop_services, Q2):
 *   `type` and `services` say what the merchant buys and repairs; shops
 *   without them buy everything and repair nothing, as before.
 * - The smith (Q3): shops that repair take items in, raise their condition
 *   stage up to the smith's best stage and give them back; the outcome is
 *   fixed, rolled or decided by a DM role, as `smith.mode` says.
 * - The secret row (always 'gm') holds the merchant's cash, DM notes and the
 *   shop journal: every booked, declined and undone trade.
 * - Papers for sale (plan 20261221_plan_next_stage/07): the shop shows how a
 *   paper looks from outside and its price, only the secret row says which
 *   document it is.
 */
import { readAiMark, type AiMarked } from '../campaignContent/aiMark';
import { parseLook, type PaperLook } from '../campaign/paperLook';
import { isAudienceKey } from '../wiki/doc';
import { isObject, UUID } from '../validate';
import { parseShowRule, type ShowRule } from '../quests/board';
import { parseItemRef, SHOP_LIMITS } from './limits';

export { SHOP_LIMITS };

export const SHOP_VERSION = 1;

/** Item categories discounts and surcharges can target */
export const SHOP_CATEGORIES = ['weapon', 'armor', 'tool', 'magic', 'gear'] as const;
export type ShopCategory = (typeof SHOP_CATEGORIES)[number];

/**
 * Finer item categories of shop services (Q2): what a merchant buys and
 * repairs. Derived from the item data (`serviceCategory` in `order.ts`).
 */
export const SERVICE_CATEGORIES = ['weapon', 'armor', 'tool', 'clothing', 'food', 'alchemy', 'magic', 'gear'] as const;
export type ServiceCategory = (typeof SERVICE_CATEGORIES)[number];
/** Kinds of goods that can be repaired (food and potions can't) */
export const REPAIRABLE_CATEGORIES: readonly ServiceCategory[] = SERVICE_CATEGORIES.filter((category) => category !== 'food' && category !== 'alchemy');

export const SHOP_TYPES = ['general', 'smithy', 'weaponsmith', 'armorer', 'tailor', 'grocer', 'alchemist', 'magic'] as const;
export type ShopType = (typeof SHOP_TYPES)[number];

export interface ShopServices {
  buys: ServiceCategory[];
  repairs: ServiceCategory[];
}

/** What each type buys and repairs until DM roles change it */
export const SHOP_TYPE_SERVICES: Record<ShopType, ShopServices> = {
  general: { buys: ['tool', 'clothing', 'food', 'gear'], repairs: [] },
  smithy: { buys: ['weapon', 'armor', 'tool'], repairs: ['weapon', 'armor', 'tool'] },
  weaponsmith: { buys: ['weapon'], repairs: ['weapon'] },
  armorer: { buys: ['armor'], repairs: ['armor'] },
  tailor: { buys: ['clothing'], repairs: ['clothing'] },
  grocer: { buys: ['food'], repairs: [] },
  alchemist: { buys: ['alchemy'], repairs: [] },
  magic: { buys: ['magic', 'alchemy'], repairs: ['magic'] },
};

/** Shops saved before Q2: they buy everything and repair nothing */
const OPEN_SERVICES: ShopServices = { buys: [...SERVICE_CATEGORIES], repairs: [] };

export const shopServices = (shop: Pick<ShopPayload, 'services'>): ShopServices => shop.services ?? OPEN_SERVICES;

export const SMITH_MODES = ['fixed', 'rolled', 'dm'] as const;
export type SmithMode = (typeof SMITH_MODES)[number];

/** The smith of a shop that repairs (Q3) */
export interface SmithSettings {
  /** The best condition stage the smith reaches */
  best: string;
  /** Fixed: the asked stage; rolled: a check against a DC per stage; dm: a DM role decides per order */
  mode: SmithMode;
  /** Price per worn stage mended, in percent of the item's price; stages above the default cost their added worth */
  percent: number;
  /** The smith's check bonus (rolled) */
  bonus: number;
}

export const DEFAULT_SMITH: SmithSettings = { best: 'good', mode: 'fixed', percent: 10, bonus: 5 };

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

/** A document for sale, as customers see it; which one it is stands in `ShopSecretPayload.papers` */
export interface ShopPaper {
  id: string;
  look: PaperLook;
  /** Copper, before the factor and the customer's adjustments */
  price: number;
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
  /** The kind of shop (Q2); absent in shops saved before */
  type?: ShopType;
  /** What the merchant buys and repairs (Q2); absent: buys everything, repairs nothing */
  services?: ShopServices;
  /** The smith (Q3); without one the shop repairs nothing */
  smith?: SmithSettings;
  /** Readers when the row is 'selected' (wiki audience key) */
  audience?: string;
  /** The assistant created or stocked it (D5) */
  ai?: AiMarked['ai'];
  /**
   * Who sees the shop (F3, `quests/board.ts`): the characters at its place,
   * everyone or DM roles. Absent in shops saved before: their stored
   * visibility and audience stay as they are.
   */
  show?: ShowRule;
  /** Papers on the shelf */
  papers?: ShopPaper[];
}

export const TRADE_STATUSES = ['booked', 'declined', 'undone'] as const;
export type TradeStatus = (typeof TRADE_STATUSES)[number];

export const DECLINE_REASONS = ['closed', 'unknown-line', 'out-of-stock', 'not-for-sale', 'not-buying', 'not-repairing', 'haggle', 'price', 'cash', 'invalid', 'not-held', 'dm-declined', 'paper-gone', 'paper-changed'] as const;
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

/** A repair in a trade: the item goes to the smith at `from` and comes back at `to` */
export interface RepairRecord {
  ref: string;
  /** Stage the item came in at; absent: the default stage */
  from?: string;
  /** Stage the customer asked for */
  target: string;
  quantity: number;
  /** Copper per piece after every factor */
  price: number;
  /** Stage it came back at; absent until decided */
  to?: string;
  /** The smith's check (rolled mode) */
  roll?: { d20: number; total: number; dc: number };
}

/** A paper that was sold or should have been */
export interface PaperLine {
  /** Its id on the shelf */
  id: string;
  /** Null when the shop didn't know any more which one it was */
  documentId: string | null;
  /** Copper after every factor */
  price: number;
  /** Its own price, at which an undo puts it back */
  base: number;
}

/** Papers somebody took along when the shop was plundered */
export interface PlunderRecord {
  id: string;
  at: string;
  /** `to`: who got it, `c:<character>` or `p:<party>` for its chest */
  papers: { id: string; documentId: string; to: string }[];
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
  /** Repairs (Q3) */
  repaired?: RepairRecord[];
  /** Id of the DM entry that gives repaired items back, and whether it was written */
  returnId?: string;
  returned?: boolean;
  /** Papers in the trade */
  papers?: PaperLine[];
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
  /** Notice boards that hang in the shop (DM only, src/lib/quests/board.ts) */
  boards?: string[];
  /** Place and merchant only DM roles may know of; the shop itself doesn't name them (links.ts) */
  links?: { worldId?: string; merchantId?: string };
  /** Which document each paper on the shelf is, by its id there */
  papers?: Record<string, string>;
  /** Papers that left without a trade, newest first */
  plundered?: PlunderRecord[];
  /** The distribution that hands out goods and cash right now (`claimPlunder`), until the shop is emptied */
  plundering?: string;
}

/** A default stock line: matched to the stock by item and condition */
export type BaseStockLine = Omit<StockLine, 'id' | 'quantity'> & { quantity: number };

export const baseStockKey = (line: { ref: string; condition?: string }): string => `${line.ref}|${line.condition ?? ''}`;

const STAGE_ID = /^[a-z0-9_-]{1,40}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/;

type Unknown = Record<string, unknown>;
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
    case 'item': {
      const ref = parseItemRef(value.ref);
      return hasOnly(value, ['kind', 'ref']) && ref ? { kind: 'item', ref } : null;
    }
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

const refOf = (line: unknown): unknown => (isObject(line) ? line.ref : undefined);

function parseBaseStock(value: unknown): BaseStockLine[] | null {
  if (!Array.isArray(value) || value.length > SHOP_LIMITS.stock) return null;
  const withIds = value.map((item, index) => (isObject(item) ? { ...item, id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}` } : item));
  const lines = parseStock(withIds);
  if (!lines) return null;
  const result = new Map<string, BaseStockLine>();
  for (const [index, { id: _id, ...line }] of lines.entries()) {
    const key = baseStockKey(line);
    const same = result.get(key);
    if (line.quantity === null) return null;
    // The same item stored with and without its revision is one line; twice the same is none of ours
    if (same && lines.slice(0, index).some((other, at) => baseStockKey(other) === key && refOf(value[at]) === refOf(value[index]))) return null;
    result.set(key, same && same.quantity > line.quantity ? same : { ...line, quantity: line.quantity });
  }
  return [...result.values()];
}

function parseStock(value: unknown): StockLine[] | null {
  if (!Array.isArray(value) || value.length > SHOP_LIMITS.stock) return null;
  const result: StockLine[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (!isObject(item) || !hasOnly(item, ['id', 'ref', 'condition', 'quantity', 'price', 'name', 'category'])) return null;
    const id = uuid(item.id);
    const ref = parseItemRef(item.ref);
    const condition = stage(item.condition);
    const quantity = item.quantity === null ? null : int(item.quantity, 0, SHOP_LIMITS.quantity);
    const price = item.price === undefined ? undefined : int(item.price, 0, SHOP_LIMITS.price);
    const name = item.name === undefined ? undefined : text(item.name, SHOP_LIMITS.name);
    const category = item.category === undefined ? undefined : (SHOP_CATEGORIES as readonly unknown[]).includes(item.category) ? (item.category as ShopCategory) : null;
    if (!id || seen.has(id) || !ref || condition === null || (item.quantity !== null && quantity === null) || price === null || name === null || category === null) return null;
    seen.add(id);
    result.push({
      id,
      ref,
      ...(condition ? { condition } : {}),
      quantity,
      ...(price !== undefined ? { price } : {}),
      ...(name ? { name } : {}),
      ...(category ? { category } : {}),
    });
  }
  return result;
}

const SHOP_KEYS = ['v', 'name', 'description', 'worldId', 'merchant', 'open', 'factor', 'buyback', 'adjustments', 'haggle', 'stock', 'type', 'services', 'smith', 'audience', 'ai', 'show', 'papers'];

const isShopType = (value: unknown): value is ShopType => SHOP_TYPES.some((type) => type === value);
const isServiceCategory = (value: unknown): value is ServiceCategory => SERVICE_CATEGORIES.some((category) => category === value);

function parseCategoryList(value: unknown): ServiceCategory[] | null {
  if (!Array.isArray(value) || value.length > SERVICE_CATEGORIES.length) return null;
  const list: ServiceCategory[] = [];
  for (const item of value) {
    if (!isServiceCategory(item) || list.includes(item)) return null;
    list.push(item);
  }
  // Stored in the fixed order, so equal choices compare equal
  return SERVICE_CATEGORIES.filter((category) => list.includes(category));
}

function parseServices(value: unknown): ShopServices | null {
  if (!isObject(value) || !hasOnly(value, ['buys', 'repairs'])) return null;
  const buys = parseCategoryList(value.buys);
  const repairs = parseCategoryList(value.repairs);
  return buys && repairs && repairs.every((category) => REPAIRABLE_CATEGORIES.includes(category)) ? { buys, repairs } : null;
}

function parsePapers(value: unknown): ShopPaper[] | null {
  if (!Array.isArray(value) || value.length > SHOP_LIMITS.papers) return null;
  const papers: ShopPaper[] = [];
  for (const item of value) {
    if (!isObject(item) || !hasOnly(item, ['id', 'look', 'price'])) return null;
    const id = uuid(item.id);
    const look = parseLook(item.look);
    const price = int(item.price, 0, SHOP_LIMITS.price);
    if (!id || papers.some((paper) => paper.id === id) || !look || price === null) return null;
    papers.push({ id, look, price });
  }
  return papers;
}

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
  if (value.type !== undefined && !isShopType(value.type)) return null;
  const services = value.services === undefined ? undefined : parseServices(value.services);
  const smith = value.smith === undefined ? undefined : parseSmith(value.smith);
  const mark = readAiMark(value.ai);
  if (services === null || smith === null || !mark) return null;
  if (value.show !== undefined && parseShowRule(value.show) === null) return null;
  const papers = parsePapers(value.papers ?? []);
  if (!papers) return null;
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
    ...(value.type !== undefined ? { type: value.type } : {}),
    ...(services ? { services } : {}),
    ...(smith ? { smith } : {}),
    ...(value.audience !== undefined ? { audience: value.audience as string } : {}),
    ...mark,
    ...(value.show !== undefined ? { show: value.show as ShowRule } : {}),
    ...(papers.length > 0 ? { papers } : {}),
  };
}

export function parseTradeLines(value: unknown): TradeLine[] | null {
  if (!Array.isArray(value) || value.length > SHOP_LIMITS.tradeLines) return null;
  const result: TradeLine[] = [];
  for (const item of value) {
    if (!isObject(item) || !hasOnly(item, ['ref', 'condition', 'quantity', 'price', 'stockId'])) return null;
    const ref = parseItemRef(item.ref);
    const condition = stage(item.condition);
    const quantity = int(item.quantity, 1, SHOP_LIMITS.quantity);
    const price = int(item.price, 0, SHOP_LIMITS.price);
    const stockId = item.stockId === undefined ? undefined : uuid(item.stockId);
    if (!ref || condition === null || quantity === null || price === null || stockId === null) return null;
    result.push({ ref, ...(condition ? { condition } : {}), quantity, price, ...(stockId ? { stockId } : {}) });
  }
  return result;
}

export function parseRepairRecords(value: unknown): RepairRecord[] | null {
  if (!Array.isArray(value) || value.length > SHOP_LIMITS.tradeLines) return null;
  const result: RepairRecord[] = [];
  for (const item of value) {
    if (!isObject(item) || !hasOnly(item, ['ref', 'from', 'target', 'quantity', 'price', 'to', 'roll'])) return null;
    const ref = parseItemRef(item.ref);
    const from = stage(item.from);
    const target = stage(item.target);
    const to = stage(item.to);
    const quantity = int(item.quantity, 1, SHOP_LIMITS.quantity);
    const price = int(item.price, 0, SHOP_LIMITS.price);
    if (!ref || from === null || !target || to === null || quantity === null || price === null) return null;
    let roll: RepairRecord['roll'];
    if (item.roll !== undefined) {
      if (!isObject(item.roll) || !hasOnly(item.roll, ['d20', 'total', 'dc'])) return null;
      const d20 = int(item.roll.d20, 1, 20);
      const total = int(item.roll.total, -10, 60);
      const dc = int(item.roll.dc, 1, 60);
      if (d20 === null || total === null || dc === null) return null;
      roll = { d20, total, dc };
    }
    result.push({ ref, ...(from ? { from } : {}), target, quantity, price, ...(to ? { to } : {}), ...(roll ? { roll } : {}) });
  }
  return result;
}

function parseSmith(value: unknown): SmithSettings | null {
  if (!isObject(value) || !hasOnly(value, ['best', 'mode', 'percent', 'bonus'])) return null;
  const best = stage(value.best);
  const percent = int(value.percent, SHOP_LIMITS.smithPercent.min, SHOP_LIMITS.smithPercent.max);
  const bonus = int(value.bonus, SHOP_LIMITS.smithBonus.min, SHOP_LIMITS.smithBonus.max);
  const mode = SMITH_MODES.find((entry) => entry === value.mode);
  return best && mode && percent !== null && bonus !== null ? { best, mode, percent, bonus } : null;
}

function parsePaperLines(value: unknown): PaperLine[] | null {
  if (!Array.isArray(value) || value.length > SHOP_LIMITS.papers) return null;
  const lines: PaperLine[] = [];
  for (const item of value) {
    if (!isObject(item) || !hasOnly(item, ['id', 'documentId', 'price', 'base'])) return null;
    const id = uuid(item.id);
    const documentId = nullableUuid(item.documentId);
    const price = int(item.price, 0, SHOP_LIMITS.cash);
    const base = int(item.base, 0, SHOP_LIMITS.price);
    if (!id || documentId === undefined || price === null || base === null) return null;
    lines.push({ id, documentId, price, base });
  }
  return lines;
}

const TAKER = /^[cp]:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function parsePlundered(value: unknown): PlunderRecord[] | null {
  if (!Array.isArray(value) || value.length > SHOP_LIMITS.plundered) return null;
  const records: PlunderRecord[] = [];
  for (const item of value) {
    if (!isObject(item) || !hasOnly(item, ['id', 'at', 'papers']) || !Array.isArray(item.papers) || item.papers.length < 1 || item.papers.length > SHOP_LIMITS.papers) return null;
    const id = uuid(item.id);
    if (!id || typeof item.at !== 'string' || !ISO.test(item.at)) return null;
    const papers: PlunderRecord['papers'] = [];
    for (const paper of item.papers) {
      if (!isObject(paper) || !hasOnly(paper, ['id', 'documentId', 'to'])) return null;
      const paperId = uuid(paper.id);
      const documentId = uuid(paper.documentId);
      if (!paperId || !documentId || typeof paper.to !== 'string' || !TAKER.test(paper.to)) return null;
      papers.push({ id: paperId, documentId, to: paper.to });
    }
    records.push({ id, at: item.at, papers });
  }
  return records;
}

function parseDocumentIds(value: unknown): Record<string, string> | null {
  if (!isObject(value) || Object.keys(value).length > SHOP_LIMITS.secretPapers) return null;
  const papers: Record<string, string> = {};
  for (const [key, document] of Object.entries(value)) {
    const id = uuid(key);
    const documentId = uuid(document);
    if (!id || !documentId || papers[id]) return null;
    papers[id] = documentId;
  }
  return papers;
}

function parseEvent(value: unknown): ShopEvent | null {
  if (!isObject(value) || !hasOnly(value, ['id', 'at', 'characterId', 'status', 'bought', 'sold', 'total', 'reason', 'repaired', 'returnId', 'returned', 'papers'])) return null;
  const id = uuid(value.id);
  const characterId = uuid(value.characterId);
  const bought = parseTradeLines(value.bought);
  const sold = parseTradeLines(value.sold);
  const total = int(value.total, -SHOP_LIMITS.cash, SHOP_LIMITS.cash);
  if (!id || !characterId || typeof value.at !== 'string' || !ISO.test(value.at) || !bought || !sold || total === null) return null;
  if (!(TRADE_STATUSES as readonly unknown[]).includes(value.status)) return null;
  if (value.reason !== undefined && !(DECLINE_REASONS as readonly unknown[]).includes(value.reason)) return null;
  const repaired = value.repaired === undefined ? undefined : parseRepairRecords(value.repaired);
  const returnId = value.returnId === undefined ? undefined : uuid(value.returnId);
  const papers = parsePaperLines(value.papers ?? []);
  if (!papers || repaired === null || returnId === null || (value.returned !== undefined && typeof value.returned !== 'boolean')) return null;
  return {
    id,
    at: value.at,
    characterId,
    status: value.status as TradeStatus,
    bought,
    sold,
    total,
    ...(value.reason !== undefined ? { reason: value.reason as DeclineReason } : {}),
    ...(repaired && repaired.length > 0 ? { repaired } : {}),
    ...(returnId ? { returnId } : {}),
    ...(typeof value.returned === 'boolean' ? { returned: value.returned } : {}),
    ...(papers.length > 0 ? { papers } : {}),
  };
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

function parseBoards(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length > SHOP_LIMITS.boards) return null;
  const ids = value.map(uuid);
  return ids.every((id) => id !== null) ? [...new Set(ids)] : null;
}

function parseHiddenLinks(value: unknown): NonNullable<ShopSecretPayload['links']> | null {
  if (!isObject(value) || !hasOnly(value, ['worldId', 'merchantId'])) return null;
  const worldId = value.worldId === undefined ? undefined : uuid(value.worldId);
  const merchantId = value.merchantId === undefined ? undefined : uuid(value.merchantId);
  if (worldId === null || merchantId === null) return null;
  return { ...(worldId ? { worldId } : {}), ...(merchantId ? { merchantId } : {}) };
}

export function parseShopSecret(value: unknown): ShopSecretPayload | null {
  if (!isObject(value) || value.v !== SHOP_VERSION || !hasOnly(value, ['v', 'shopId', 'cash', 'notes', 'journal', 'baseStock', 'adjustmentNotes', 'boards', 'links', 'papers', 'plundered', 'plundering'])) return null;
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
  const boards = value.boards === undefined ? [] : parseBoards(value.boards);
  if (boards === null) return null;
  const links = value.links === undefined ? {} : parseHiddenLinks(value.links);
  if (links === null) return null;
  const papers = parseDocumentIds(value.papers ?? {});
  const plundered = parsePlundered(value.plundered ?? []);
  const plundering = value.plundering === undefined ? undefined : uuid(value.plundering);
  if (!papers || !plundered || plundering === null) return null;
  return {
    v: SHOP_VERSION,
    shopId,
    cash,
    notes,
    journal,
    ...(baseStock && baseStock.length > 0 ? { baseStock } : {}),
    ...(Object.keys(adjustmentNotes).length > 0 ? { adjustmentNotes } : {}),
    ...(boards.length > 0 ? { boards } : {}),
    ...(Object.keys(links).length > 0 ? { links } : {}),
    ...(Object.keys(papers).length > 0 ? { papers } : {}),
    ...(plundered.length > 0 ? { plundered } : {}),
    ...(plundering ? { plundering } : {}),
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
  type: 'general',
  services: withTypeServices('general'),
});

/** The services a type presets, as fresh lists */
export const withTypeServices = (type: ShopType): ShopServices => ({ buys: [...SHOP_TYPE_SERVICES[type].buys], repairs: [...SHOP_TYPE_SERVICES[type].repairs] });

/**
 * The services after another type was picked; null for no type. `repairs`:
 * what the shop repairs stays, because its editor doesn't show it while item
 * conditions are off.
 */
export function servicesOfType(type: ShopType | null, repairs?: readonly ServiceCategory[]): ShopServices | null {
  if (!repairs?.length) return type ? withTypeServices(type) : null;
  return { buys: type ? withTypeServices(type).buys : [...SERVICE_CATEGORIES], repairs: [...repairs] };
}

export const emptyShopSecret = (shopId: string): ShopSecretPayload => ({ v: SHOP_VERSION, shopId, cash: null, notes: '', journal: [] });

/** Adds an event to the journal; the oldest fall out at the limit */
export function addJournalEvent(secret: ShopSecretPayload, event: ShopEvent): ShopSecretPayload {
  const journal = [event, ...secret.journal.filter((entry) => entry.id !== event.id)].slice(0, SHOP_LIMITS.journal);
  return { ...secret, journal };
}

/** A paper of the shop with the document it stands for, as DM roles know it */
export interface ShelfPaper extends ShopPaper {
  documentId: string;
}

/** Papers both rows know: one only the shop names has no document behind it, one only the secret row names is not for sale */
export const shelfPapers = (shop: Pick<ShopPayload, 'papers'>, secret: Pick<ShopSecretPayload, 'papers'>): ShelfPaper[] =>
  (shop.papers ?? []).flatMap((paper) => {
    const documentId = secret.papers?.[paper.id];
    return documentId ? [{ ...paper, documentId }] : [];
  });

/** The shop without some of its papers */
export function withoutPapers<T extends Pick<ShopPayload, 'papers'>>(shop: T, ids: readonly string[]): T {
  const { papers = [], ...rest } = shop;
  const left = papers.filter((paper) => !ids.includes(paper.id));
  return { ...(rest as T), ...(left.length > 0 ? { papers: left } : {}) };
}

/** The secret row without the documents of some papers */
export function withoutDocuments(secret: ShopSecretPayload, ids: readonly string[]): ShopSecretPayload {
  const { papers = {}, ...rest } = secret;
  const left = Object.entries(papers).filter(([id]) => !ids.includes(id));
  return { ...rest, ...(left.length > 0 ? { papers: Object.fromEntries(left) } : {}) };
}

/** Whether one more paper fits into the shop */
export const hasShelfRoom = (shop: Pick<ShopPayload, 'papers'>, secret: Pick<ShopSecretPayload, 'papers'>): boolean =>
  (shop.papers?.length ?? 0) < SHOP_LIMITS.papers && Object.keys(secret.papers ?? {}).length < SHOP_LIMITS.secretPapers;

/** Puts a paper on the shelf; null when it is full */
export function shelve(shop: ShopPayload, secret: ShopSecretPayload, { documentId, ...paper }: ShelfPaper): { shop: ShopPayload; secret: ShopSecretPayload } | null {
  if (!hasShelfRoom(shop, secret)) return null;
  return { shop: { ...shop, papers: [...(shop.papers ?? []), paper] }, secret: { ...secret, papers: { ...secret.papers, [paper.id]: documentId } } };
}

/** Notes who took papers along, further ones of the same plundering in the same note; the oldest notes fall out at the limit */
export function addPlundered(secret: ShopSecretPayload, record: PlunderRecord): ShopSecretPayload {
  const before = secret.plundered?.find((entry) => entry.id === record.id);
  const others = (secret.plundered ?? []).filter((entry) => entry.id !== record.id);
  return { ...secret, plundered: [{ ...record, papers: [...(before?.papers ?? []), ...record.papers] }, ...others].slice(0, SHOP_LIMITS.plundered) };
}
