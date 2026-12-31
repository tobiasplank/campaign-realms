/**
 * What a distribution does to every holder (redesign step 19): points, coins
 * and items before and after, one row each. The summary before saving, and
 * beside the steps what was entered so far.
 */
import type { ReactNode } from 'react';
import Button from '../../base/Button';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/items';
import '../../../i18n/parts/players';
import type { CurrencyBook, Purse } from '../../../lib/campaign/currency';
import { applyInventoryChanges, type HeldItem, type Holdings, type InventoryChange, type ItemChange } from '../../../lib/campaign/inventory';
import { itemShares } from '../../../lib/campaign/shareHoldings';
import { clampXp } from '../../../lib/campaign/advancements';
import { xpChange } from '../../../lib/rules/srd521/advancement';
import { formatMessage } from '../../../lib/ui/format';
import { coinAbbr, purseLines } from '../currency/labels';
import HolderFace, { type HolderPicture } from '../shared/HolderFace';
import { Change, signedNumber } from './shared';
import styles from '../../../styles/shares.late.css?url';

export { styles };

export interface ReviewedHolder {
  /** Id of a character or NPC, or `party:<id>` */
  key: string;
  name: string;
  /** What they hold now; null where it can't be read */
  before: Holdings | null;
  change: { coins: Purse; items: readonly ItemChange[] };
  /** Points on top, below zero what is taken away, and what they have now */
  xp: { amount: number; before: number | null; level: number | null } | null;
  /** Not enough there to take it */
  short?: boolean;
  /** Not all entries open, so what the holder has isn't known */
  unread?: boolean;
}

interface ReviewRowsProps {
  holders: readonly ReviewedHolder[];
  pictures: ReadonlyMap<string, HolderPicture>;
  book: CurrencyBook;
  labelOf: (item: HeldItem | ItemChange) => string;
  defaultCondition: string | null;
  /** Leads back to where the first of it was entered */
  onEdit?: (holder: ReviewedHolder) => void;
  t: TranslationDictionary['distribution'];
  c: TranslationDictionary['currencies'];
  lang: string;
}

const NOBODY = '00000000-0000-7000-8000-000000000000';

/** Coins after a change: they may be paid with others and come back as change */
function coinsAfter(before: Holdings, coins: Purse, book: CurrencyBook): Purse {
  const entry = (id: string, purse: Purse): InventoryChange => ({ v: 2, id, characterId: NOBODY, coins: purse, items: [], reason: '' });
  return applyInventoryChanges({ items: [], coins: 0 }, [entry('00000000-0000-7000-8000-000000000001', before.coins), entry(NOBODY, coins)], book).coins;
}

export default function ReviewRows({ holders, pictures, book, labelOf, defaultCondition, onEdit, t, c, lang }: ReviewRowsProps) {
  const number = (value: number) => value.toLocaleString(lang);
  const signed = (amount: number) => <span className={`font-semibold ${amount < 0 ? 'realm-loss' : 'realm-gain'}`}>{signedNumber(amount, lang)}</span>;

  const lines = ({ before, change, xp }: ReviewedHolder): ReactNode[] => {
    const found: ReactNode[] = [];
    if (xp && xp.before !== null) {
      const after = clampXp(xp.before + xp.amount);
      const reached = xp.level === null ? null : xpChange(xp.before, after, xp.level).reached;
      found.push(
        <>
          <Change text={t.xpBar.change} before={number(xp.before)} after={number(after)} /> {signed(after - xp.before)}
          {reached !== null && <span className="block font-bold text-gold">{formatMessage(t.xpBar.reached, { level: reached })}</span>}
        </>,
      );
    } else if (xp) found.push(<>{signed(xp.amount)} {t.xpShort}</>);
    const after = before && coinsAfter(before, change.coins, book);
    for (const { key, count, currency, coin } of purseLines(change.coins, book)) {
      const name = currency && coin ? coinAbbr(currency, coin, c) : c.unknownCoin;
      found.push(
        after ? (
          <>
            <Change text={formatMessage(t.coinChange, { coin: name })} before={number(before.coins[key] ?? 0)} after={number(after[key] ?? 0)} /> {signed(count)}
          </>
        ) : (
          <>{signed(count)} {name}</>
        ),
      );
    }
    for (const { item, amount, before: had, after: has } of itemShares(before, change.items, defaultCondition)) {
      found.push(
        <>
          {signed(amount)} <span className="text-fg">{labelOf(item)}</span>
          {had !== null && has !== null && had !== 0 && (
            <>
              {' · '}
              <Change text={t.countChange} before={number(had)} after={number(has)} />
            </>
          )}
        </>,
      );
    }
    return found;
  };

  return (
    <ul className="realm-surface realm-list-rule">
      {holders.map((holder) => {
        const changes = lines(holder);
        return (
          <li key={holder.key} className="flex items-start gap-3.5 p-3">
            <HolderFace holder={holder.key} picture={pictures.get(holder.key)} />
            <div className="min-w-0 flex-1 space-y-0.5 text-xs text-fg-secondary">
              <h3 className="realm-picture-rows__name">{holder.name}</h3>
              {holder.short && <p className="font-semibold text-warning">{holder.key.startsWith('party:') ? t.notEnoughInChest : t.notEnoughFor}</p>}
              {holder.unread && <p className="text-warning">{t.unread.card}</p>}
              {changes.length === 0 && !holder.short && <p>{t.noChange}</p>}
              {changes.map((line, index) => (
                <p key={index}>{line}</p>
              ))}
            </div>
            {onEdit && <Button size="sm" variant="ghost" icon="pencil" aria-label={formatMessage(t.editOf, { name: holder.name })} onClick={() => onEdit(holder)} />}
          </li>
        );
      })}
    </ul>
  );
}
