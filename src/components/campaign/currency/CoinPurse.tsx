/**
 * Coins of a character, one line per kind with its icon, grouped by
 * currency, and as stacks. Changing them: ExchangeDialog.tsx.
 */
import type { CSSProperties } from 'react';
import type { TranslationDictionary } from '../../../i18n/en';
import { activeCoins, mainCoin, purseValue, totalText, type CurrencyBook, type Purse } from '../../../lib/campaign/currency';
import { stackDiscs } from '../../../lib/campaign/coinStacks';
import { formatMessage } from '../../../lib/ui/format';
import CoinIcon from './CoinIcon';
import { coinAbbr, coinMetal, coinName, currencyName, purseLines } from './labels';
import '../../../styles/play.css';

interface CoinPurseProps {
  purse: Purse;
  book: CurrencyBook;
  labels: TranslationDictionary['currencies'];
  lang: string;
}

export default function CoinPurse({ purse, book, labels: t, lang }: CoinPurseProps) {
  const lines = purseLines(purse, book);
  const currencies = [...new Set(lines.map((line) => line.currency?.id ?? ''))];
  const grouped = currencies.length > 1;

  return (
    <div className="space-y-2">
      {currencies.map((currencyId) => {
        const group = lines.filter((line) => (line.currency?.id ?? '') === currencyId);
        const currency = group[0]?.currency;
        return (
          <div key={currencyId} className="space-y-1">
            {grouped && <p className="text-2xs font-semibold uppercase tracking-wider text-fg-muted">{currency ? currencyName(currency, t) : t.unknownCoin}</p>}
            <ul className="flex flex-wrap gap-x-4 gap-y-1">
              {group.map((line) => {
                const name = line.currency && line.coin ? coinName(line.currency, line.coin, t) : t.unknownCoin;
                return (
                  <li key={line.key} className="flex items-center gap-1.5 text-sm text-fg" title={name}>
                    {line.coin ? <CoinIcon icon={line.coin.icon} /> : null}
                    <span className="font-mono">{line.count.toLocaleString(lang)}</span>
                    <span className="text-fg-secondary">{line.currency && line.coin ? coinAbbr(line.currency, line.coin, t) : t.unknownCoin}</span>
                    <span className="sr-only">{name}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

/** Every coin of the currencies in these purses, so that the stacks of several holders stand in the same columns; coins never used for change (electrum) only where they are held */
function comparedCoins(coins: Purse, book: CurrencyBook): ReturnType<typeof purseLines> {
  const shown = new Set(purseLines(coins, book).map((line) => line.currency));
  const all = book.currencies.filter((currency) => shown.has(currency)).flatMap((currency) => activeCoins(currency).filter((coin) => !coin.noChange).map((coin) => `${currency.id}:${coin.id}`));
  return purseLines({ ...Object.fromEntries(all.map((key) => [key, 1])), ...coins }, book);
}

/** What the coins of each currency are worth together, in its main coin */
export function purseTotals(lines: ReturnType<typeof purseLines>, t: CoinPurseProps['labels'], lang: string) {
  const currencies = [...new Map(lines.flatMap((line) => (line.currency ? [[line.currency.id, line.currency] as const] : []))).values()];
  return currencies.map((currency) => {
    const held: Purse = Object.fromEntries(lines.filter((line) => line.currency?.id === currency.id).map((line) => [line.key, line.count]));
    const main = mainCoin(currency);
    if (!main) return null;
    const value = purseValue(held, currency) / main.value;
    return { key: currency.id, name: currencies.length > 1 ? currencyName(currency, t) : null, text: `${totalText(value, lang)} ${coinAbbr(currency, main, t)}` };
  });
}

/**
 * Coins as stacks in their metal (inventory, phase F2, C2): one stack per
 * coin held, largest first, the count and name below. Below the stacks the
 * total value in the main coin of each currency. With `before` the stacks
 * show a change to `purse`: coins that come fall on top, those that go leave
 * a red outline (`shares.late.css`), and kinds nobody holds stand there
 * empty; null when the coins before are not known.
 */
export function CoinStacks({ purse, before, book, labels: t, lang, noTotal = false }: CoinPurseProps & { before?: Purse | null; noTotal?: boolean }) {
  const held = purseLines(purse, book);
  const lines = before ? comparedCoins({ ...purse, ...before }, book) : held;
  const totals = purseTotals(held, t, lang);
  const compared = !!before && lines.some((line) => (purse[line.key] ?? 0) !== (before[line.key] ?? 0));
  return (
    <div className="space-y-4">
      <ul className="realm-coin-stacks" data-compared={before !== undefined || undefined}>
        {lines.map((line) => {
          const tone = line.coin?.icon.kind === 'set' ? line.coin.icon.tone : 'neutral';
          const count = purse[line.key] ?? 0;
          const start = before === undefined ? count : before ? (before[line.key] ?? 0) : null;
          const change = count - (start ?? 0);
          const { discs, from } = stackDiscs(count, start, compared);
          return (
            <li key={line.key} className={`realm-coin-stack realm-coin--${tone}`} data-change={change === 0 ? undefined : change > 0 ? 'more' : 'less'}>
              {change !== 0 && <span className="realm-coin-stack__change realm-num">{change.toLocaleString(lang, { signDisplay: 'exceptZero' }).replace('-', '\u2212')}</span>}
              <span className="realm-coin-stack__discs" aria-hidden="true">
                {discs === 0 && <span className="realm-coin-stack__none" />}
                {Array.from({ length: discs }, (_, index) => (
                  // Coins fall one after the other from the bottom up and leave from the top down
                  <span key={index} className="realm-coin-stack__disc" {...(index >= from && { 'data-new': 'true', style: { '--turn': change > 0 ? index - from : discs - 1 - index } as CSSProperties })} />
                ))}
              </span>
              {before !== null && <span className="realm-num text-xl font-semibold leading-tight text-heading">{count.toLocaleString(lang)}</span>}
              <span className="text-2xs leading-tight text-fg-muted">{line.currency && line.coin ? coinMetal(line.currency, line.coin, t) : t.unknownCoin}</span>
              {compared && (
                // Also without a change, unseen: the numbers of all stacks stand on one line
                <span className={`realm-coin-stack__before text-2xs text-fg-muted${change === 0 ? ' invisible' : ''}`} aria-hidden={change === 0}>
                  {formatMessage(t.before, { count: (start ?? 0).toLocaleString(lang) })}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {!noTotal && totals.some(Boolean) && (
        <dl className="space-y-0.5">
          {totals.map(
            (total) =>
              total && (
                <div key={total.key}>
                  <dt className="text-2xs text-fg-muted">{total.name ? `${t.totalValue} · ${total.name}` : t.totalValue}</dt>
                  <dd className="realm-num text-2xl font-bold text-heading">{total.text}</dd>
                </div>
              ),
          )}
        </dl>
      )}
    </div>
  );
}
