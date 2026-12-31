/**
 * The painting that stands for a shop in lists (redesign, plan
 * documentation/20261230_plan_redesign_foundation.md): shops have no picture
 * of their own, their kind has one.
 */
import type { ArtId } from '../art';
import type { ShopType } from './shop';

const SHOP_ART: Record<ShopType, ArtId> = {
  general: 'place-shop',
  smithy: 'place-hearth',
  weaponsmith: 'place-hearth',
  armorer: 'place-hearth',
  tailor: 'banner-village',
  grocer: 'banner-indoors',
  alchemist: 'place-study',
  magic: 'place-observatory',
};

/** Shops saved before the kinds came are general stores */
export const shopArt = (type: ShopType | undefined): ArtId => SHOP_ART[type ?? 'general'];
