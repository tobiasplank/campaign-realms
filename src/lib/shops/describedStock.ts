/** Goods of a shop that lost the name customers read; apart, because only the shops page puts it back (phase H). */
import { clip } from '../validate';
import type { ItemInfo } from './order';
import { SHOP_LIMITS, type StockLine } from './shop';

/**
 * Campaign goods with the name, kind and price customers read, where a line
 * lost them: whoever can't open the item has nothing else to go by. `nameOf`
 * gives null for items it doesn't know. Returns the same list when nothing
 * is missing.
 */
export function describedStock<T extends Pick<StockLine, 'ref' | 'name' | 'category' | 'price'>>(lines: readonly T[], nameOf: (ref: string) => string | null, infoOf: (ref: string) => ItemInfo | null): readonly T[] {
  let changed = false;
  const next = lines.map((line) => {
    if (line.name || !line.ref.startsWith('campaign:')) return line;
    const name = nameOf(line.ref);
    const info = infoOf(line.ref);
    if (!name || !info) return line;
    changed = true;
    return { ...line, name: clip(name, SHOP_LIMITS.name), category: info.category, ...(line.price === undefined && info.cost !== null ? { price: info.cost } : {}) };
  });
  return changed ? next : lines;
}
