/**
 * Inventory entries of former members that don't count because no DM
 * confirmed them in time (plan documentation/20261225_plan_account_deletion.md,
 * section 9): what each would change, so a DM knows what they confirm.
 */
import type { TranslationDictionary } from '../../../i18n/en';
import type { CurrencyBook } from '../../../lib/campaign/currency';
import type { HeldItem, ItemChange } from '../../../lib/campaign/inventory';
import type { OpenedEntry } from '../../../lib/campaign/inventoryStore';
import { formerMark } from '../../../lib/crypto/formerMembers';
import { itemsText, signedPurse } from '../distribution/shared';
import FormerNote from './FormerNote';
import '../../../i18n/parts/items';

interface Props<T extends OpenedEntry> {
  campaignId: string;
  entries: readonly T[];
  /** Name before the goods, where several holders are shown */
  holderOf?: (opened: T) => string;
  labelOf: (item: HeldItem | ItemChange) => string;
  book: CurrencyBook;
  isDm: boolean;
  dictionary: TranslationDictionary;
  lang: string;
}

export default function FormerEntries<T extends OpenedEntry>({ campaignId, entries, holderOf, labelOf, book, isDm, dictionary, lang }: Props<T>) {
  if (entries.length === 0) return null;
  return (
    <FormerNote
      rows={entries.map(({ entry }) => ({ id: entry.id, campaignId, former: formerMark('', entry.origin) ?? undefined }))}
      isDm={isDm}
      ledger={
        <span className="my-1 block space-y-0.5">
          {entries.map((opened) => (
            <span key={opened.entry.id} className="block">
              {[holderOf?.(opened), signedPurse(opened.change.coins, book, dictionary.currencies, lang), itemsText(opened.change.items, labelOf, lang, true), opened.change.reason].filter(Boolean).join(' · ')}
            </span>
          ))}
        </span>
      }
    />
  );
}
