/**
 * What a shop links to in the world register: its place and its merchant
 * (hidden links, 2026-12-25; the same rule as src/lib/world/links.ts). A
 * shop players read must not name the id of a place or person kept for DM
 * roles, because their browsers decrypt the whole payload. Such ids stand in
 * the shop's secret row (`ShopSecretPayload.links`). `loadShops` puts both
 * together for DM roles, `storeShop` takes them apart.
 *
 * Hidden is hidden whoever reads the shop, so a shop shown to other
 * characters later needs no second look. In the shop `HIDDEN_LINK`
 * stands in their place, so its readers see an unknown place or person. The
 * shop itself always wins: a link named there counts, whatever the secret row
 * still says after an interrupted save.
 */
import { knownLink, marked, splitByReaders, type Split, type VisibilityOf } from '../world/links';
import type { ShopPayload, ShopSecretPayload } from './shop';

export interface ShopLinks {
  worldId: string | null;
  merchantId: string | null;
}

export const SHOP_LINK_FIELDS = ['worldId', 'merchantId'] as const;

export const NO_SHOP_LINKS: ShopLinks = { worldId: null, merchantId: null };

/** `open` stays in the shop, `hidden` goes into the secret row */
export type SplitShopLinks = Split<ShopLinks>;

export const linksOfShop = (shop: Pick<ShopPayload, 'worldId' | 'merchant'>): ShopLinks => ({ worldId: shop.worldId, merchantId: shop.merchant.worldId });

export const hiddenLinksOf = (secret: Pick<ShopSecretPayload, 'links'> | null | undefined): ShopLinks => ({ ...NO_SHOP_LINKS, ...secret?.links });

export const sameShopLinks = (a: ShopLinks, b: ShopLinks): boolean => SHOP_LINK_FIELDS.every((field) => a[field] === b[field]);

export const withShopLinks = <P extends Pick<ShopPayload, 'worldId' | 'merchant'>>(shop: P, links: ShopLinks): P => ({ ...shop, worldId: links.worldId, merchant: { ...shop.merchant, worldId: links.merchantId } });

/** The shop as DM roles see it. A merchant with a free name has no person behind it. */
export function mergeShopLinks(shop: ShopPayload, hidden: ShopLinks): ShopPayload {
  const { worldId, merchantId } = linksOfShop(shop);
  return withShopLinks(shop, { worldId: knownLink(worldId) ?? hidden.worldId ?? worldId, merchantId: knownLink(merchantId) ?? (shop.merchant.name ? null : hidden.merchantId) ?? merchantId });
}

export function withHiddenLinks(secret: ShopSecretPayload, hidden: ShopLinks): ShopSecretPayload {
  const { links: _links, ...rest } = secret;
  if (sameShopLinks(hidden, NO_SHOP_LINKS)) return rest;
  return { ...rest, links: { ...(hidden.worldId ? { worldId: hidden.worldId } : {}), ...(hidden.merchantId ? { merchantId: hidden.merchantId } : {}) } };
}

export const splitShopLinks = (links: ShopLinks, stored: ShopLinks | null, visibilityOf: VisibilityOf): SplitShopLinks => marked(SHOP_LINK_FIELDS, splitByReaders(SHOP_LINK_FIELDS, links, stored, visibilityOf));

/** Links that stay as they are keep standing where they stand; `reconcileShopLinks` moves them */
export function keptShopLinks(links: ShopLinks, stored: ShopLinks): SplitShopLinks {
  const at = (field: keyof ShopLinks, open: boolean) => ((stored[field] === links[field]) === open ? links[field] : null);
  return marked(SHOP_LINK_FIELDS, { open: { worldId: at('worldId', true), merchantId: at('merchantId', true) }, hidden: { worldId: at('worldId', false), merchantId: at('merchantId', false) } });
}

/** The shop row as it stands on the server, for writers that change nothing else of it than its readers */
export const storedShop = (shop: { payload: ShopPayload; stored?: ShopLinks }): ShopPayload => (shop.stored ? withShopLinks(shop.payload, shop.stored) : shop.payload);
