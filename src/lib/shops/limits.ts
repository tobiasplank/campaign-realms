/**
 * Limits of shops and what an item reference looks like (phase H; split from
 * shop.ts, so reading an order in the inventory ledger needs no shop).
 */
import { withRevision } from '../srd/content';

export const SHOP_LIMITS = {
  name: 120,
  description: 4000,
  merchant: 120,
  note: 200,
  adjustments: 60,
  stock: 300,
  journal: 200,
  boards: 100,
  tradeLines: 60,
  /** Papers on the shelf */
  papers: 20,
  /** In the secret row there may be more for a moment: new ones go in first, sold ones out last */
  secretPapers: 40,
  /** One each time: a paper comes with three rows of its own */
  orderPapers: 1,
  plundered: 50,
  notes: 20000,
  quantity: 100_000,
  price: 100_000_000,
  cash: 1_000_000_000,
  factor: { min: 10, max: 1000 },
  buyback: { min: 0, max: 100 },
  adjustment: { min: -90, max: 300 },
  dc: { min: 1, max: 40 },
  smithPercent: { min: 0, max: 200 },
  smithBonus: { min: -5, max: 20 },
} as const;

const ITEM_REF = /^(srd|campaign):\S{1,200}$/;

/** An item reference as stored, campaign items with their revision; null for anything else */
export const parseItemRef = (value: unknown): string | null => (typeof value === 'string' && ITEM_REF.test(value) ? withRevision(value) : null);
