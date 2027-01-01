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

/** What the SRD says for a whole bundle: pounds and copper pieces */
export const BUNDLES: Record<string, { weight: number; cost: number }> = {
  arrows: { weight: 1, cost: 100 },
  bolts: { weight: 1.5, cost: 100 },
  'firearm-bullets': { weight: 2, cost: 300 },
  needles: { weight: 1, cost: 100 },
  'sling-bullets': { weight: 1.5, cost: 4 },
};

const bundleOf = (item: ItemLike) => {
  const srd = BUNDLES[slugOf(item) ?? ''];
  return srd && item?.data.bundle ? { ...srd, pieces: item.data.bundle.quantity } : null;
};

/** Pounds of one piece; undefined when the item names no weight */
export function pieceWeight(item: ItemLike): number | undefined {
  const bundle = bundleOf(item);
  return bundle && item?.data.weight === bundle.weight ? bundle.weight / bundle.pieces : item?.data.weight;
}

/** Price of one piece in whole copper pieces, at least one where a bundle costs anything; undefined when the item has none */
export function pieceCost(item: ItemLike): number | undefined {
  const bundle = bundleOf(item);
  return bundle && item?.data.cost === bundle.cost ? Math.max(1, Math.round(bundle.cost / bundle.pieces)) : item?.data.cost;
}

/** How the item is handed out at once, and what that is worth: a bundle of ammunition, one piece of anything else */
export function handedOut(item: NonNullable<ItemLike>): { pieces: number; cost?: number } {
  const bundle = bundleOf(item);
  const { cost } = item.data;
  if (!bundle || cost === undefined) return { pieces: bundle?.pieces ?? 1, ...(cost !== undefined ? { cost } : {}) };
  return { pieces: bundle.pieces, cost: cost === bundle.cost ? cost : cost * bundle.pieces };
}
