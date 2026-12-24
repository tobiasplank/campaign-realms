/**
 * Kinds of campaign content shops enters (campaignContent/registry.ts).
 */
import { strict, type ContentKinds } from '../campaignContent/registry';
import { parseShop, parseShopSecret } from './shop';

export const SHOP_CONTENT = {
  shop: strict(parseShop),
  shop_secret: strict(parseShopSecret),
} as const satisfies ContentKinds;
