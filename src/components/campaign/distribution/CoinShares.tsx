/**
 * Who gets or loses which coins (feedback of the session on 2026-12-29): the
 * stacks of the character sheet for every recipient, where the coins that
 * come or go stand out while the amounts are typed.
 */
import type { ReactNode } from 'react';
import { CoinStacks } from '../currency/CoinPurse';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/items';
import '../../../i18n/parts/players';
import { addPurses, type CurrencyBook, type Purse } from '../../../lib/campaign/currency';
import { formatPurse } from '../currency/labels';
import type { HolderPicture } from '../shared/HolderFace';
import ShareRow from './ShareRow';
import type { Recipient } from './shared';
import styles from '../../../styles/shares.late.css?url';

export { styles };

export interface CoinShare extends Recipient {
  /** Coins now; null when they can't be read */
  held: Purse | null;
  /** What comes on top, below zero what goes away */
  change: Purse;
  /** Not enough there to take it */
  short: boolean;
  /** Fields of this recipient */
  field?: ReactNode;
}

interface CoinSharesProps {
  shares: readonly CoinShare[];
  faces: ReadonlyMap<string, HolderPicture>;
  /** The currency whose coins are shown */
  currencyId: string;
  book: CurrencyBook;
  remainder: string | null;
  t: TranslationDictionary['distribution'];
  c: TranslationDictionary['currencies'];
  lang: string;
}

export default function CoinShares({ shares, faces, currencyId, book, remainder, t, c, lang }: CoinSharesProps) {
  const ofCurrency = (purse: Purse): Purse => Object.fromEntries(Object.entries(purse).filter(([key, count]) => count !== 0 && key.startsWith(`${currencyId}:`)));
  return (
    <div className="space-y-2">
      <ul className="grid gap-2 lg:grid-cols-2">
        {shares.map(({ held, change, short, field, ...recipient }) => {
          const before = held && ofCurrency(held);
          const now = ofCurrency(change);
          const empty = Object.keys(before ?? {}).length === 0 && Object.keys(now).length === 0;
          const after = addPurses(before ?? {}, now);
          const lacking = recipient.key.startsWith('party:') ? t.notEnoughInChest : t.notEnoughFor;
          const spoken = [before ? formatPurse(after, book, c, lang) || c.noCoins : t.xpBar.unknown, short && lacking].filter(Boolean).join(' · ');
          return (
            <ShareRow key={recipient.key} alone recipient={recipient} picture={faces.get(recipient.key)} spoken={spoken} about={short && <span className="text-xs font-semibold text-warning">{lacking}</span>}>
              <div>
                {!before && <p className="text-xs text-fg-secondary">{t.xpBar.unknown}</p>}
                {empty ? before && <p className="text-xs text-fg-secondary">{c.noCoins}</p> : <CoinStacks purse={after} before={before} book={book} labels={c} lang={lang} noTotal />}
              </div>
              {field}
            </ShareRow>
          );
        })}
      </ul>
      {remainder && <p className="text-xs text-fg-secondary">{remainder}</p>}
    </div>
  );
}
