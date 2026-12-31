/** What the windows of gifts and trades need to know about the things of the character (redesign step 19) */
import type { ReactNode } from 'react';
import type { CurrencyBook } from '../../../lib/campaign/currency';
import type { HeldItem, Holdings, TransferLine } from '../../../lib/campaign/inventory';
import type { ItemFilter } from '../../../lib/campaign/offerPicker';
import type { TranslationDictionary } from '../../../i18n/en';
import type { InventoryLedgerView } from '../useInventoryLedger';

export interface TradeGoods {
  /** What the character can give: its holdings minus what open offers set aside */
  available: Holdings;
  /** What it holds, with what lies on tables */
  held: Holdings;
  book: CurrencyBook;
  labelOf: (item: HeldItem) => string;
  /** Its condition, or what a text item says; null where there is nothing to say */
  detailOf: (item: HeldItem) => string | null;
  pictureOf: (item: HeldItem) => ReactNode;
  categoryOf: (item: HeldItem) => Exclude<ItemFilter, 'all'>;
  /** What lies in so many pieces of a container */
  contentsOf: (item: HeldItem, count: number) => HeldItem[];
  lineText: (line: TransferLine) => string;
}

/** What every step of the window gets */
export interface TradeStep {
  ledger: InventoryLedgerView;
  goods: TradeGoods;
  dictionary: TranslationDictionary;
  lang: string;
}
