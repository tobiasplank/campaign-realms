/**
 * What a shop links to in the world register: its place and its merchant
 * (hidden links, 2026-12-25; the same rule as src/lib/world/links.ts). A
 * shop players read must not name the id of a place or person kept for DM
 * roles, because their browsers decrypt the whole payload. Such ids stand in
 * the shop's secret row (`ShopSecretPayload.links`). `loadShops` puts both
 * together for DM roles, `storeShop` takes them apart.
 *
 * Hidden is hidden whoever reads the shop, so a shop shown to other
 * characters later needs no second look. The shop itself always wins: a link
 * named there counts, whatever the secret row still says after an
 * interrupted save.
 */
import type { VisibilityOf } from '../world/links';
import type { ShopPayload, ShopSecretPayload } from './shop';

export interface ShopLinks {
  worldId: string | null;
  merchantId: string | null;
}

export const SHOP_LINK_FIELDS = ['worldId', 'merchantId'] as const;

export const NO_SHOP_LINKS: ShopLinks = { worldId: null, merchantId: null };

export interface SplitShopLinks {
  /** Stays in the shop */
  open: ShopLinks;
  /** Goes into the secret row */
  hidden: ShopLinks;
}

export const linksOfShop = (shop: Pick<ShopPayload, 'worldId' | 'merchant'>): ShopLinks => ({ worldId: shop.worldId, merchantId: shop.merchant.worldId });

export const hiddenLinksOf = (secret: Pick<ShopSecretPayload, 'links'> | null | undefined): ShopLinks => ({ ...NO_SHOP_LINKS, ...secret?.links });

export const sameShopLinks = (a: ShopLinks, b: ShopLinks): boolean => SHOP_LINK_FIELDS.every((field) => a[field] === b[field]);

export const withShopLinks = <P extends Pick<ShopPayload, 'worldId' | 'merchant'>>(shop: P, links: ShopLinks): P => ({ ...shop, worldId: links.worldId, merchant: { ...shop.merchant, worldId: links.merchantId } });

/** The shop as DM roles see it. A merchant with a free name has no person behind it. */
export function mergeShopLinks(shop: ShopPayload, hidden: ShopLinks): ShopPayload {
  return withShopLinks(shop, { worldId: shop.worldId ?? hidden.worldId, merchantId: shop.merchant.worldId ?? (shop.merchant.name ? null : hidden.merchantId) });
}

export function withHiddenLinks(secret: ShopSecretPayload, hidden: ShopLinks): ShopSecretPayload {
  const { links: _links, ...rest } = secret;
  if (sameShopLinks(hidden, NO_SHOP_LINKS)) return rest;
  return { ...rest, links: { ...(hidden.worldId ? { worldId: hidden.worldId } : {}), ...(hidden.merchantId ? { merchantId: hidden.merchantId } : {}) } };
}

/**
 * Where the links belong. A target nobody can find stays where it was
 * (`stored`: the shop as it is on the server) and is hidden in a new link:
 * unknown is not the same as open.
 */
export function splitShopLinks(links: ShopLinks, stored: ShopLinks | null, visibilityOf: VisibilityOf): SplitShopLinks {
  const open = { ...NO_SHOP_LINKS };
  const hidden = { ...NO_SHOP_LINKS };
  for (const field of SHOP_LINK_FIELDS) {
    const id = links[field];
    if (!id) continue;
    const target = visibilityOf(id);
    (target === 'gm' || (target === undefined && stored?.[field] !== id) ? hidden : open)[field] = id;
  }
  return { open, hidden };
}

/** Links that stay as they are keep standing where they stand; `reconcileShopLinks` moves them */
export function keptShopLinks(links: ShopLinks, stored: ShopLinks): SplitShopLinks {
  const at = (field: keyof ShopLinks, open: boolean) => ((stored[field] === links[field]) === open ? links[field] : null);
  return { open: { worldId: at('worldId', true), merchantId: at('merchantId', true) }, hidden: { worldId: at('worldId', false), merchantId: at('merchantId', false) } };
}

/** The shop row as it stands on the server, for writers that change nothing else of it than its readers */
export const storedShop = (shop: { payload: ShopPayload; stored?: ShopLinks }): ShopPayload => (shop.stored ? withShopLinks(shop.payload, shop.stored) : shop.payload);
