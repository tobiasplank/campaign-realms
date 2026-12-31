/** The rows of the shop's form (phase H; redesign): goods and discounts while they are written, and what is stored of them */
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/shops';
import { uuidV7 } from '../../lib/crypto/campaignContent';
import type { OpenShop } from '../../lib/shops';
import { SHOP_CATEGORIES, SHOP_LIMITS, baseStockKey, type AdjustmentTarget, type BaseStockLine, type ShopAdjustment, type ShopCategory, type StockLine } from '../../lib/shops/shop';
import { contentKey } from '../../lib/srd/content';
import { clip } from '../../lib/validate';
import type { ShopContext } from './context';

export interface AdjustmentRow {
  id: string;
  kind: AdjustmentTarget['kind'];
  /** Category, item reference or party / character id */
  value: string;
  percent: number | null;
  note: string;
}

export interface StockRow {
  id: string;
  ref: string;
  condition: string;
  unlimited: boolean;
  quantity: number | null;
  /** Gold pieces; null for the item's own price */
  priceGp: number | null;
  /** Default stock (phase H2); null for none */
  base: number | null;
}

/**
 * The list with a removed row at its old place again, whatever else changed
 * since; null when so many came meanwhile that it has no room.
 */
export function putBack<T>(list: readonly T[], row: T, at: number, max: number, idOf: (row: T) => string): T[] | null {
  if (list.some((entry) => idOf(entry) === idOf(row))) return [...list];
  return list.length >= max ? null : list.toSpliced(at, 0, row);
}

export const toGp = (copper: number | undefined | null) => (copper === undefined || copper === null ? null : copper / 100);
export const toCopper = (gp: number | null) => (gp === null ? null : Math.round(gp * 100));

const targetValue = (target: AdjustmentTarget): string => (target.kind === 'category' ? target.category : target.kind === 'item' ? target.ref : target.id);

export const newStockRow = (): StockRow => ({ id: uuidV7(), ref: '', condition: '', unlimited: false, quantity: 1, priceGp: null, base: null });
export const newAdjustmentRow = (): AdjustmentRow => ({ id: uuidV7(), kind: 'category', value: SHOP_CATEGORIES[0], percent: -10, note: '' });

export const adjustmentRows = (shop: OpenShop | null, context: Pick<ShopContext, 'currentRef'>): AdjustmentRow[] =>
  (shop?.payload.adjustments ?? []).map((entry) => ({
    id: entry.id,
    kind: entry.target.kind,
    value: entry.target.kind === 'item' ? context.currentRef(entry.target.ref) : targetValue(entry.target),
    percent: entry.percent,
    note: shop?.secret?.payload.adjustmentNotes?.[entry.id] ?? entry.note ?? '',
  }));

function targetOf({ kind, value }: AdjustmentRow): AdjustmentTarget | null {
  if (kind === 'category') {
    const category = SHOP_CATEGORIES.find((entry) => entry === value);
    return category ? { kind, category } : null;
  }
  if (!value) return null;
  return kind === 'item' ? { kind, ref: value } : { kind, id: value };
}

export const storedAdjustments = (rows: readonly AdjustmentRow[]): ShopAdjustment[] =>
  rows.flatMap((row) => {
    const target = targetOf(row);
    return target && row.percent ? [{ id: row.id, target, percent: row.percent, note: row.note.trim() }] : [];
  });

/** What a discount is for, as a row names it */
export function adjustmentName(row: AdjustmentRow, context: Pick<ShopContext, 'itemLabel' | 'parties' | 'characters'>, dictionary: TranslationDictionary): string {
  const t = dictionary.shops;
  if (row.kind === 'category') {
    const category: ShopCategory | undefined = SHOP_CATEGORIES.find((entry) => entry === row.value);
    return category ? t.categories[category] : t.unknown;
  }
  if (row.kind === 'item') return context.itemLabel(row.value);
  return (row.kind === 'party' ? context.parties : context.characters).find((entry) => entry.id === row.value)?.name ?? t.unknown;
}

export function stockRows(shop: OpenShop | null, context: Pick<ShopContext, 'currentRef' | 'infoOf'>): StockRow[] {
  // Campaign items keep a snapshot price; only show it when it differs from the item
  const ownPrice = (line: { ref: string; price?: number }) => (line.price !== undefined && !(line.ref.startsWith('campaign:') && line.price === context.infoOf(line.ref)?.cost) ? toGp(line.price) : null);
  // The items to pick have today's revision, the lines the one they were added with
  const today = <T extends { ref: string }>(line: T): T => ({ ...line, ref: context.currentRef(line.ref) });
  const base = new Map((shop?.secret?.payload.baseStock ?? []).map(today).map((line) => [baseStockKey(line), line]));
  const rows: StockRow[] = (shop?.payload.stock ?? []).map(today).map((line) => {
    const key = baseStockKey(line);
    const entry = base.get(key);
    base.delete(key);
    return { id: line.id, ref: line.ref, condition: line.condition ?? '', unlimited: line.quantity === null, quantity: line.quantity, priceGp: ownPrice(line), base: entry?.quantity ?? null };
  });
  // Default lines whose stock line is gone come back as sold-out rows
  for (const line of base.values()) rows.push({ id: uuidV7(), ref: line.ref, condition: line.condition ?? '', unlimited: false, quantity: 0, priceGp: ownPrice(line), base: line.quantity });
  return rows;
}

export function storedStock(rows: readonly StockRow[], shop: OpenShop | null, context: Pick<ShopContext, 'infoOf' | 'itemLabel'>): { stock: StockLine[]; baseStock: BaseStockLine[] } {
  const baseStock: BaseStockLine[] = [];
  const baseKeys = new Set<string>();
  const stock = rows
    .filter((row) => row.ref)
    .map((row) => {
      const isCampaign = row.ref.startsWith('campaign:');
      const info = isCampaign ? context.infoOf(row.ref) : null;
      // An item nobody can open here keeps what its line says
      const stored = isCampaign ? shop?.payload.stock.find((line) => line.id === row.id && contentKey(line.ref) === contentKey(row.ref)) : undefined;
      const price = toCopper(row.priceGp) ?? info?.cost ?? undefined;
      const line: StockLine = {
        id: row.id,
        ref: row.ref,
        ...(row.condition ? { condition: row.condition } : {}),
        quantity: row.unlimited ? null : Math.max(0, row.quantity ?? 0),
        ...(price !== undefined ? { price } : {}),
        ...(info ? { name: clip(context.itemLabel(row.ref), SHOP_LIMITS.name), category: info.category } : { ...(stored?.name ? { name: stored.name } : {}), ...(stored?.category ? { category: stored.category } : {}) }),
      };
      if (!row.unlimited && row.base !== null && row.base > 0 && !baseKeys.has(baseStockKey(line))) {
        baseKeys.add(baseStockKey(line));
        const { id: _id, ...rest } = line;
        baseStock.push({ ...rest, quantity: Math.min(row.base, SHOP_LIMITS.quantity) });
      }
      return line;
    });
  return { stock, baseStock };
}
