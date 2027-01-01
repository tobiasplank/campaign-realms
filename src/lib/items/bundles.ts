/**
 * Ammunition is sold in bundles (SRD 5.2.1, "Ammunition"): its weight and
 * price stand for the whole bundle (`data.bundle`), while sheets, shops,
 * chests and loot count single pieces. Only the character's starting
 * equipment buys whole bundles (`src/lib/rules/srd521/equipment.ts`).
 *
 * A weight or price that differs from the SRD was set by hand and counts per
 * piece as it stands, and so do those of a campaign's own items.
 */
import type { ItemData } from '../srd/schema.ts';

type ItemLike = { ref?: string; data: ItemData } | null | undefined;

const PREFIX = 'srd:item:';
export const slugOf = (item: ItemLike) => (item?.ref?.startsWith(PREFIX) ? item.ref.slice(PREFIX.length) : null);

/** What the SRD says of a whole bundle: pounds, copper pieces, how many it holds and what they are kept in */
export const BUNDLES: Record<string, { weight: number; cost: number; quantity: number; storage: string }> = {
  arrows: { weight: 1, cost: 100, quantity: 20, storage: 'quiver' },
  bolts: { weight: 1.5, cost: 100, quantity: 20, storage: 'crossbow-bolt-case' },
  'firearm-bullets': { weight: 2, cost: 300, quantity: 10, storage: 'pouch' },
  needles: { weight: 1, cost: 100, quantity: 50, storage: 'pouch' },
  'sling-bullets': { weight: 1.5, cost: 4, quantity: 20, storage: 'pouch' },
};

/** One piece of a bundle: pounds, and whole copper pieces, at least one */
export const pieceOf = ({ weight, cost, quantity }: { weight: number; cost: number; quantity: number }) => ({ weight: weight / quantity, cost: Math.max(1, Math.round(cost / quantity)) });

const bundleOf = (item: ItemLike) => {
  const srd = BUNDLES[slugOf(item) ?? ''];
  return srd && item?.data.bundle ? { ...srd, quantity: item.data.bundle.quantity } : null;
};

/** Pounds of one piece; undefined when the item names no weight */
export function pieceWeight(item: ItemLike): number | undefined {
  const bundle = bundleOf(item);
  return bundle && item?.data.weight === bundle.weight ? pieceOf(bundle).weight : item?.data.weight;
}

/** Price of one piece in whole copper pieces, at least one where a bundle costs anything; undefined when the item has none */
export function pieceCost(item: ItemLike): number | undefined {
  const bundle = bundleOf(item);
  return bundle && item?.data.cost === bundle.cost ? pieceOf(bundle).cost : item?.data.cost;
}

/** How the item is handed out at once, and what that is worth: a bundle of ammunition, one piece of anything else */
export function handedOut(item: NonNullable<ItemLike>): { pieces: number; cost?: number } {
  const bundle = bundleOf(item);
  const { cost } = item.data;
  if (!bundle || cost === undefined) return { pieces: bundle?.quantity ?? 1, ...(cost !== undefined ? { cost } : {}) };
  return { pieces: bundle.quantity, cost: cost === bundle.cost ? cost : cost * bundle.quantity };
}
