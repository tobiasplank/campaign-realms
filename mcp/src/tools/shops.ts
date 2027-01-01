/**
 * Shop tools (plan 20261215_plan_claude_mcp_server.md, M4, decided
 * 2026-12-18): DM roles let the assistant set up shops and their goods.
 * A new shop is hidden from players until a DM role shows it in the app;
 * goods are SRD items or the campaign's own items, priced by the shop's
 * rules in `src/lib/shops/order.ts`. Cash, trades, orders, price adjustments
 * and haggling stay in the app (decision D6): the tools only write the shop
 * through `saveShop` / `updateShop` and refill through `restockFromBase`.
 */
import type { Tool, ToolResult } from '../protocol';
import { AI_PROPERTY, aiArg, CAMPAIGN_PROPERTY, campaignArg, choice, count, flag, InputError, only, optionalId, text } from '../input';
import { nextAiStage, type AiStage } from '../../../src/lib/campaignContent/aiMark';
import { isObject, type PlainObject } from '../../../src/lib/validate';
import type { OpenCampaign } from '../session';
import { baseStockKey, emptyShop, parseShop, SHOP_LIMITS, SHOP_TYPES, withTypeServices, type BaseStockLine, type ShopCategory, type ShopPayload, type ShopSecretPayload, type ShopType, type StockLine } from '../../../src/lib/shops/shop';
import { fetchShopRecipients, loadShops, restockFromBase, saveShop, shopRows, updateShop } from '../../../src/lib/shops';
import { itemInfoOf } from '../../../src/lib/shops/order';
import { loadWorldNodes, matchesKind, type WorldNode } from '../../../src/lib/world';
import { loadCampaignLibrary, type CampaignLibrary } from '../../../src/lib/campaignContent/library';
import { campaignRef, contentKey, parseContentRef } from '../../../src/lib/srd/content';
import { isOwnDisabled } from '../../../src/lib/campaignContent/resolve';
import { parseContentData } from '../../../src/lib/srd/schema';
import { fetchSrdNames } from '../../../src/lib/srd/client';
import { uuidV7 } from '../../../src/lib/crypto/campaignContent';
import { sameName } from './worldPlan';
import { explain, requireDm, requireModule, type ToolContext } from './context';
import { requireConfirmed } from '../origin';

const fail = (message: string): ToolResult => ({ text: message, isError: true });

/** Most goods one call adds */
export const GOODS_MAX = 60;

/** An item the shop can stock: SRD item or campaign item with its snapshot */
export interface StockItem {
  ref: string;
  /** Campaign content behind it, also when a variant stands in for an SRD item */
  id?: string;
  names: string[];
  /** Not every character may use it yet, so a buyer's sheet can't name it */
  locked?: true;
  /** Campaign items: what customers see, since they may not open the item */
  snapshot?: { name: string; category: ShopCategory; cost: number | null };
}

export interface GoodsArg {
  item: string;
  /** Null: unlimited */
  quantity: number | null;
  /** Own price per piece in copper */
  price?: number;
  /** "Restock" fills up to this many */
  base?: number;
}

const GOODS_PROPERTY = {
  goods: {
    type: 'array',
    maxItems: GOODS_MAX,
    description: 'Goods: SRD items by name or slug (srd_search), or campaign items by name or id.',
    items: {
      type: 'object',
      properties: {
        item: { type: 'string', description: 'Item name in English or German, SRD slug ("longsword"), or campaign item id.' },
        quantity: { type: 'integer', minimum: 0, maximum: SHOP_LIMITS.quantity, description: 'Pieces in stock; leave out with unlimited.' },
        unlimited: { type: 'boolean', description: 'Never runs out.' },
        priceGp: { type: 'number', minimum: 0, description: 'Own price per piece in gold pieces instead of the item\'s price.' },
        base: { type: 'integer', minimum: 0, maximum: SHOP_LIMITS.quantity, description: 'Default stock that "Restock" fills up to.' },
      },
      required: ['item'],
      additionalProperties: false,
    },
  },
} as const;

/** The goods of a call, checked; unknown keys are rejected */
export function parseGoods(input: PlainObject): GoodsArg[] {
  const raw = input.goods ?? [];
  if (!Array.isArray(raw) || raw.length > GOODS_MAX) throw new InputError(`"goods" must be a list of at most ${GOODS_MAX} entries.`);
  return raw.map((value: unknown): GoodsArg => {
    if (!isObject(value)) throw new InputError('Every entry of "goods" must be an object with "item".');
    only(value, ['item', 'quantity', 'unlimited', 'priceGp', 'base']);
    const unlimited = flag(value, 'unlimited');
    if (unlimited && value.quantity !== undefined) throw new InputError('Give "quantity" or "unlimited", not both.');
    const quantity = unlimited ? null : value.quantity === undefined ? 1 : count(value, 'quantity', SHOP_LIMITS.quantity);
    let price: number | undefined;
    if (value.priceGp !== undefined) {
      if (typeof value.priceGp !== 'number' || !Number.isFinite(value.priceGp) || value.priceGp < 0) throw new InputError('"priceGp" must be a number of gold pieces from 0.');
      price = Math.round(value.priceGp * 100);
      if (price > SHOP_LIMITS.price) throw new InputError('"priceGp" is too high.');
    }
    const base = value.base === undefined ? undefined : count(value, 'base', SHOP_LIMITS.quantity);
    return { item: text(value, 'item', 200), quantity, ...(price !== undefined ? { price } : {}), ...(base !== undefined ? { base } : {}) };
  });
}

/** Finds an item by reference, slug, id or name; null when nothing or more than one item matches */
export function findItem(items: readonly StockItem[], wanted: string): StockItem | null {
  const key = wanted.trim();
  const exact = items.find((item) => item.ref === key || item.ref === `srd:item:${key}` || (item.id !== undefined && item.id === contentKey(key).replace('campaign:', '')));
  if (exact) return exact;
  const named = items.filter((item) => item.names.some((name) => sameName(name, key)));
  return named.length === 1 ? named[0] : null;
}

/** Stock and default stock lines of the goods; throws when an item is unknown */
export function goodsLines(items: readonly StockItem[], goods: readonly GoodsArg[], newId: () => string): { lines: StockLine[]; base: BaseStockLine[] } {
  const lines: StockLine[] = [];
  const base: BaseStockLine[] = [];
  const unknown: string[] = [];
  for (const entry of goods) {
    const item = findItem(items, entry.item);
    if (!item) {
      unknown.push(entry.item);
      continue;
    }
    const price = entry.price ?? item.snapshot?.cost ?? undefined;
    const line: StockLine = {
      id: newId(),
      ref: item.ref,
      quantity: entry.quantity,
      ...(price !== undefined && price !== null ? { price } : {}),
      ...(item.snapshot ? { name: item.snapshot.name.slice(0, SHOP_LIMITS.name), category: item.snapshot.category } : {}),
    };
    lines.push(line);
    if (entry.base !== undefined && entry.base > 0) {
      const { id: _id, quantity: _quantity, ...rest } = line;
      base.push({ ...rest, quantity: entry.base });
    }
  }
  if (unknown.length) throw new InputError(`Unknown or ambiguous items: ${unknown.join(', ')}. Use srd_search (kind item) for SRD items, or the exact name or id of a campaign item.`);
  return { lines, base };
}

/** Adds goods: the same item (without a condition) grows by the new pieces, whatever its revision; new items are appended */
export function mergeStock(stock: readonly StockLine[], added: readonly StockLine[]): StockLine[] {
  const next = stock.map((line) => ({ ...line }));
  for (const line of added) {
    const same = next.find((entry) => contentKey(entry.ref) === contentKey(line.ref) && !entry.condition);
    if (!same) next.push(line);
    else if (same.quantity !== null) same.quantity = line.quantity === null ? null : Math.min(same.quantity + line.quantity, SHOP_LIMITS.quantity);
  }
  if (next.length > SHOP_LIMITS.stock) throw new InputError(`A shop holds at most ${SHOP_LIMITS.stock} goods.`);
  return next;
}

/** Default stock with the new lines: an item already there takes the new number */
export function mergeBase(base: readonly BaseStockLine[], added: readonly BaseStockLine[]): BaseStockLine[] {
  const byKey = new Map(base.map((line) => [baseStockKey(line), line]));
  for (const line of added) {
    const same = [...byKey.values()].find((entry) => contentKey(entry.ref) === contentKey(line.ref) && entry.condition === line.condition);
    const next = same ? { ...line, ref: same.ref } : line;
    byKey.set(baseStockKey(next), next);
  }
  return [...byKey.values()];
}

/** A shop with goods added; everything else in both rows stays, papers on the shelf included */
export const withGoods = (shop: ShopPayload, secret: ShopSecretPayload, lines: readonly StockLine[], base: readonly BaseStockLine[], stage: AiStage) => ({
  shop: { ...shop, stock: mergeStock(shop.stock, lines), ai: nextAiStage(shop, stage) },
  secret: base.length ? { ...secret, baseStock: mergeBase(secret.baseStock ?? [], base) } : secret,
});

/** Tells the assistant which goods buyers could not read on their sheets */
export function lockedNote(items: readonly StockItem[], lines: readonly Pick<StockLine, 'ref'>[]): string {
  const names = items.flatMap((item) => (item.locked && lines.some((line) => line.ref === item.ref) ? [item.names[0] ?? item.ref] : []));
  return names.length ? ` Not unlocked for every character yet: ${names.join(', ')}. Whoever buys them can't read them on the sheet until a DM role unlocks them in the content area.` : '';
}

/** SRD items and the campaign's own items the reader can open */
async function stockItems(open: OpenCampaign): Promise<StockItem[]> {
  const [index, library] = await Promise.all([fetchSrdNames(false, 'de'), loadCampaignLibrary(open.summary.id, open.keys, open.identity)]);
  const srd = index.filter((entry) => entry.kind === 'item').map((entry) => ({ ref: `srd:item:${entry.slug}`, names: [entry.slug, ...Object.values(entry.name)] }));
  return withCampaignItems(srd, library);
}

/**
 * SRD items plus the campaign's own. A variant is the SRD item it stands in
 * for, found by its own name and id as well; one that is not in use is no
 * item to sell. Everything else is named with its current revision, as the
 * app does. What the campaign disabled is nothing new to sell.
 */
export function withCampaignItems(srd: readonly StockItem[], { entries, ruleset }: Pick<CampaignLibrary, 'entries' | 'ruleset'>): StockItem[] {
  const items = new Map(srd.map((item) => [item.ref, item]));
  for (const key of ruleset.manifest.excluded) items.delete(key);
  for (const entry of entries) {
    if (entry.kind !== 'item') continue;
    if (isOwnDisabled(ruleset.manifest, entry.id)) {
      const original = Object.entries(ruleset.manifest.overrides).find(([, id]) => id === entry.id)?.[0];
      if (original) items.delete(original);
      continue;
    }
    const data = parseContentData('item', entry.payload.data);
    if (!data) continue;
    const names = Object.values(entry.payload.name).filter((name): name is string => typeof name === 'string' && name.length > 0);
    if (parseContentRef(entry.payload.lineageId)?.source === 'srd') {
      const original = Object.entries(ruleset.manifest.overrides).find(([, id]) => id === entry.id)?.[0];
      const item = original ? items.get(original) : undefined;
      if (item) items.set(item.ref, { ...item, id: entry.id, names: [...item.names, ...names] });
      continue;
    }
    const ref = campaignRef(entry.id, entry.handle.revision);
    const info = itemInfoOf(data, ref);
    const open = entry.visibility === 'party' && ruleset.manifest.characterOptions[entry.id]?.scope === 'all';
    items.set(ref, { ref, id: entry.id, names, ...(open ? {} : { locked: true as const }), snapshot: { name: names[0] ?? '', category: info.category, cost: info.cost } });
  }
  return [...items.values()];
}

export interface ShopArgs {
  name: string;
  description: string;
  placeId: string | null;
  merchantId: string | null;
  merchantName: string;
  type: ShopType;
  visibility: 'gm' | 'party';
  factor: number;
  notes: string;
  goods: GoodsArg[];
  ai?: AiStage;
}

const SHOP_ARG_KEYS = ['name', 'description', 'placeId', 'merchantId', 'merchantName', 'type', 'visibility', 'factor', 'dmNotes', 'goods', 'ai'] as const;

export function parseShopArgs(input: PlainObject): ShopArgs {
  const factor = input.factor === undefined ? 100 : count(input, 'factor', SHOP_LIMITS.factor.max);
  if (factor < SHOP_LIMITS.factor.min) throw new InputError(`"factor" must be from ${SHOP_LIMITS.factor.min} to ${SHOP_LIMITS.factor.max}.`);
  const args: ShopArgs = {
    name: text(input, 'name', SHOP_LIMITS.name),
    description: text(input, 'description', SHOP_LIMITS.description, false),
    placeId: optionalId(input, 'placeId'),
    merchantId: optionalId(input, 'merchantId'),
    merchantName: text(input, 'merchantName', SHOP_LIMITS.merchant, false),
    type: choice(input, 'type', SHOP_TYPES, 'general'),
    visibility: choice(input, 'visibility', ['gm', 'party'] as const, 'gm'),
    factor,
    notes: text(input, 'dmNotes', SHOP_LIMITS.notes, false),
    goods: parseGoods(input),
    ...(input.ai !== undefined ? { ai: aiArg(input) } : {}),
  };
  if (args.merchantId && args.merchantName) throw new InputError('Give "merchantId" or "merchantName", not both.');
  return args;
}

/** The new shop's payload; place and merchant must be a place and a person of the register */
export function newShopPayload(args: ShopArgs, nodes: readonly WorldNode[], lines: StockLine[], stage: AiStage): ShopPayload {
  const place = args.placeId ? nodes.find((node) => node.id === args.placeId) : undefined;
  if (args.placeId && (!place || !matchesKind(place.payload.type, 'place'))) throw new InputError('placeId is not a place of the world register. Use world_list (kind place).');
  const merchant = args.merchantId ? nodes.find((node) => node.id === args.merchantId) : undefined;
  if (args.merchantId && (!merchant || !matchesKind(merchant.payload.type, 'person'))) throw new InputError('merchantId is not a person of the world register. Use world_list (kind person).');
  const draft: ShopPayload = {
    ...emptyShop(args.name),
    description: args.description,
    worldId: args.placeId,
    merchant: { worldId: args.merchantId, name: args.merchantId ? '' : args.merchantName },
    factor: args.factor,
    type: args.type,
    services: withTypeServices(args.type),
    stock: lines,
    ai: args.ai ?? stage,
  };
  const payload = parseShop(draft);
  if (!payload) throw new InputError('The shop does not fit the shop format (too many goods or texts too long).');
  return payload;
}

async function openShops(session: ToolContext['session'], publicId: string): Promise<OpenCampaign> {
  const open = await session.open(publicId);
  requireDm(open);
  requireModule(open, 'shops');
  return open;
}

export function shopTools({ session }: ToolContext): Tool[] {
  return [
    {
      name: 'shop_create',
      title: 'Set up a shop',
      description:
        'DM roles: sets up a shop with its place, merchant, kind (what it buys and repairs) and goods. It stays hidden from players (visibility gm) until a DM role shows it in the app, unless visibility party is asked for. Cash, price adjustments, haggling and the smith are set in the app; trading always happens there.',
      inputSchema: {
        type: 'object',
        properties: {
          ...CAMPAIGN_PROPERTY,
          name: { type: 'string', maxLength: SHOP_LIMITS.name },
          description: { type: 'string', maxLength: SHOP_LIMITS.description, description: 'What customers read about the shop.' },
          placeId: { type: 'string', description: 'Place of the world register where the shop is (world_list kind place).' },
          merchantId: { type: 'string', description: 'Person of the world register who runs it (world_list kind person).' },
          merchantName: { type: 'string', maxLength: SHOP_LIMITS.merchant, description: 'Merchant name when there is no person in the register.' },
          type: { type: 'string', enum: [...SHOP_TYPES], description: 'Kind of shop; sets what the merchant buys and repairs. Default general.' },
          visibility: { type: 'string', enum: ['gm', 'party'], description: 'gm: hidden from players (default); party: every member sees it.' },
          factor: { type: 'integer', minimum: SHOP_LIMITS.factor.min, maximum: SHOP_LIMITS.factor.max, description: 'Prices in percent of the item prices (default 100).' },
          dmNotes: { type: 'string', maxLength: SHOP_LIMITS.notes, description: 'Only DM roles read them.' },
          ...GOODS_PROPERTY,
          ...AI_PROPERTY,
        },
        required: ['campaign', 'name'],
        additionalProperties: false,
      },
      async call(input) {
        only(input, ['campaign', ...SHOP_ARG_KEYS]);
        const publicId = campaignArg(input);
        const args = parseShopArgs(input);
        try {
          const open = await openShops(session, publicId);
          const [nodes, items] = await Promise.all([loadWorldNodes(open.summary.id, open.keys, open.identity), args.goods.length ? stockItems(open) : Promise.resolve([])]);
          const { lines, base } = goodsLines(items, args.goods, uuidV7);
          const payload = newShopPayload(args, nodes, lines, 'generated');
          const recipients = await fetchShopRecipients(open.summary.id, open.identity);
          const id = await saveShop(
            { campaignId: open.summary.id, id: uuidV7(), payload, visibility: args.visibility, cash: null, notes: args.notes, baseStock: base, previous: null },
            recipients,
            open.keys,
            open.identity,
          );
          return { text: `Set up shop ${id} "${payload.name}" with ${lines.length} goods${args.visibility === 'gm' ? ', hidden from players until a DM role shows it in the app' : ''}.${lockedNote(items, lines)}` };
        } catch (err) {
          if (err instanceof InputError) return fail(err.message);
          return fail(explain(err));
        }
      },
    },
    {
      name: 'shop_stock_add',
      title: 'Add goods to a shop',
      description: 'DM roles: adds goods to a shop (shop_list for the id). An item already on offer gets the new pieces added; "base" also sets the default stock that "Restock" fills up to.',
      inputSchema: {
        type: 'object',
        properties: { ...CAMPAIGN_PROPERTY, shopId: { type: 'string' }, ...GOODS_PROPERTY, ...AI_PROPERTY },
        required: ['campaign', 'shopId', 'goods'],
        additionalProperties: false,
      },
      async call(input) {
        only(input, ['campaign', 'shopId', 'goods', 'ai']);
        const publicId = campaignArg(input);
        const shopId = optionalId(input, 'shopId');
        const goods = parseGoods(input);
        if (!goods.length) return fail('Give at least one entry in "goods".');
        const stage = aiArg(input) ?? 'assisted';
        try {
          const open = await openShops(session, publicId);
          const shop = (await loadShops(open.summary.id, open.keys, open.identity)).find((entry) => entry.id === shopId);
          if (!shop) return fail('No shop with this id. Use shop_list.');
          requireConfirmed(...shopRows(shop));
          const items = await stockItems(open);
          const { lines, base } = goodsLines(items, goods, uuidV7);
          await updateShop(
            open.summary.id,
            shop.id,
            (current, secret) => withGoods(current, secret, lines, base, stage),
            open.keys,
            open.identity,
          );
          return { text: `Added ${lines.length} goods to shop ${shop.id} "${shop.payload.name}".${lockedNote(items, lines)}` };
        } catch (err) {
          if (err instanceof InputError) return fail(err.message);
          return fail(explain(err));
        }
      },
    },
    {
      name: 'shop_restock',
      title: 'Restock a shop',
      description: 'DM roles: fills the shop\'s goods up to its default stock, as "Restock" in the app does. Shops without a default stock stay as they are.',
      inputSchema: { type: 'object', properties: { ...CAMPAIGN_PROPERTY, shopId: { type: 'string' } }, required: ['campaign', 'shopId'], additionalProperties: false },
      async call(input) {
        only(input, ['campaign', 'shopId']);
        const publicId = campaignArg(input);
        const shopId = optionalId(input, 'shopId');
        try {
          const open = await openShops(session, publicId);
          const shop = (await loadShops(open.summary.id, open.keys, open.identity)).find((entry) => entry.id === shopId);
          if (!shop) return fail('No shop with this id. Use shop_list.');
          requireConfirmed(...shopRows(shop));
          if (!shop.secret?.payload.baseStock?.length) return fail('This shop has no default stock. Set it with shop_stock_add ("base") or in the app.');
          const changed = await restockFromBase(open.summary.id, shop.id, open.keys, open.identity);
          return { text: changed ? `Restocked ${changed} goods of shop "${shop.payload.name}".` : `Shop "${shop.payload.name}" was already fully stocked.` };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
  ];
}
