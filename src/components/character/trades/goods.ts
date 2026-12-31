/** What the windows of gifts and trades need to know about the things of the character (redesign step 19) */
import '../../../i18n/parts/trades';
import type { ReactNode } from 'react';
import type { CurrencyBook } from '../../../lib/campaign/currency';
import type { HeldItem, Holdings, TransferLine } from '../../../lib/campaign/inventory';
import { isEmptyOffer, type ItemFilter } from '../../../lib/campaign/offerPicker';
import { counted } from '../../../lib/ui/counted';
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
  /** It names a container beside other items: the container arrives empty, packing is each owner's own */
  arrivesLoose: (line: TransferLine) => boolean;
  lineText: (line: TransferLine) => string;
}

/** What one side gives in a line of text: its papers by number, they have no names for the other side */
export const offerText = (goods: TradeGoods, line: TransferLine, papers: number, t: TranslationDictionary['trades'], lang: string): string =>
  [(!isEmptyOffer(line) || papers === 0) && goods.lineText(line), papers > 0 && counted(t.papersOf, papers, lang)].filter(Boolean).join(', ');

/** What every step of the window gets */
export interface TradeStep {
  ledger: InventoryLedgerView;
  goods: TradeGoods;
  dictionary: TranslationDictionary;
  lang: string;
}
