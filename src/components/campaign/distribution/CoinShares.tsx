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
import ShareCard, { type ShareFace } from './ShareCard';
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
  faces: ReadonlyMap<string, ShareFace>;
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
      <ul className="grid gap-3 xl:grid-cols-2">
        {shares.map(({ held, change, short, field, ...recipient }) => {
          const before = held && ofCurrency(held);
          const now = ofCurrency(change);
          const empty = Object.keys(before ?? {}).length === 0 && Object.keys(now).length === 0;
          const after = addPurses(before ?? {}, now);
          const spoken = [before ? formatPurse(after, book, c, lang) || c.noCoins : t.xpBar.unknown, short && t.notEnoughFor].filter(Boolean).join(' · ');
          return (
            <ShareCard key={recipient.key} recipient={recipient} face={faces.get(recipient.key)} spoken={spoken} about={short && <span className="text-2xs font-semibold text-warning">{t.notEnoughFor}</span>}>
              <div>
                {!before && <p className="text-2xs text-fg-muted">{t.xpBar.unknown}</p>}
                {empty ? before && <p className="text-2xs text-fg-muted">{c.noCoins}</p> : <CoinStacks purse={after} before={before} book={book} labels={c} lang={lang} noTotal />}
              </div>
              {field}
            </ShareCard>
          );
        })}
      </ul>
      {remainder && <p className="text-2xs text-fg-muted">{remainder}</p>}
    </div>
  );
}
