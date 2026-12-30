/**
 * Coins of a character, one line per kind with its icon, grouped by
 * currency. With `onExchange` the owner swaps coins within one currency at
 * their fixed values (phase P2c).
 */
import { useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import NumberField from '../../base/NumberField';
import SelectField from '../../base/SelectField';
import type { TranslationDictionary } from '../../../i18n/en';
import { activeCoins, exchangeCoins, mainCoin, purseValue, splitCoinKey, totalText, type CurrencyBook, type Purse } from '../../../lib/campaign/currency';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import CoinIcon from './CoinIcon';
import { coinAbbr, coinName, currencyName, formatPurse, purseLines } from './labels';
import '../../../styles/play.css';

interface CoinPurseProps {
  purse: Purse;
  book: CurrencyBook;
  labels: TranslationDictionary['currencies'];
  lang: string;
  onExchange?: (coins: Purse) => Promise<void>;
}

export default function CoinPurse({ purse, book, labels: t, lang, onExchange }: CoinPurseProps) {
  const [exchanging, setExchanging] = useState(false);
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
      {onExchange &&
        (exchanging ? (
          <ExchangeForm purse={purse} book={book} t={t} lang={lang} onExchange={onExchange} onClose={() => setExchanging(false)} />
        ) : (
          <Button variant="ghost" size="sm" icon="swap" onClick={() => setExchanging(true)}>
            {t.exchange}
          </Button>
        ))}
    </div>
  );
}

export function ExchangeForm({
  purse,
  book,
  t,
  lang,
  onExchange,
  onClose,
}: {
  purse: Purse;
  book: CurrencyBook;
  t: TranslationDictionary['currencies'];
  lang: string;
  onExchange: (coins: Purse) => Promise<void>;
  onClose: () => void;
}) {
  const held = purseLines(purse, book).filter((line) => line.currency && line.coin);
  const [from, setFrom] = useState(held[0]?.key ?? '');
  const [count, setCount] = useState<number | null>(held[0]?.count ?? null);
  const fromParts = splitCoinKey(from);
  const currency = held.find((line) => line.key === from)?.currency ?? null;
  const targets = currency ? activeCoins(currency).filter((coin) => coin.id !== fromParts?.coinId) : [];
  const [to, setTo] = useState(targets[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const available = purse[from] ?? 0;
  const target = targets.some((coin) => coin.id === to) ? to : (targets[0]?.id ?? '');
  const change = currency && fromParts && count ? exchangeCoins(currency, fromParts.coinId, count, target) : null;
  const tooMany = (count ?? 0) > available;
  const give = change ? Object.fromEntries(Object.entries(change).filter(([, value]) => value < 0).map(([key, value]) => [key, -value])) : {};
  const receive = change ? Object.fromEntries(Object.entries(change).filter(([, value]) => value > 0)) : {};

  const submit = async () => {
    if (!change || tooMany) return;
    setBusy(true);
    setError(null);
    try {
      await onExchange(change);
      showToast(t.exchangeDone);
      onClose();
    } catch (err) {
      console.error('[inventory] Exchange failed:', err);
      setError(t.exchangeFailed);
    } finally {
      setBusy(false);
    }
  };

  if (held.length === 0) return null;
  return (
    <div className="space-y-3 rounded-lg border border-line-subtle bg-surface-sunken/40 p-3">
      <div className="flex flex-wrap items-start gap-3">
        <SelectField
          label={t.exchangeFrom}
          value={from}
          onChange={(next) => {
            setFrom(next);
            setCount(purse[next] ?? null);
          }}
          options={held.map((line) => ({ value: line.key, label: `${coinName(line.currency!, line.coin!, t)} (${line.count.toLocaleString(lang)})` }))}
          className="w-56"
        />
        <NumberField label={t.exchangeCount} value={count} onChange={setCount} min={1} max={available} className="w-32" />
        {currency && (
          <SelectField
            label={t.exchangeTo}
            value={target}
            onChange={setTo}
            options={targets.map((coin) => ({ value: coin.id, label: coinName(currency, coin, t) }))}
            className="w-56"
          />
        )}
      </div>
      <p className="text-2xs text-fg-muted">{t.exchangeHint}</p>
      {tooMany ? (
        <Alert tone="warning">{t.exchangeMissing}</Alert>
      ) : change ? (
        <p className="text-xs text-fg">{formatMessage(t.exchangePreview, { give: formatPurse(give, book, t, lang), receive: formatPurse(receive, book, t, lang) })}</p>
      ) : (
        count !== null && <p className="text-xs text-fg-muted">{t.exchangeTooSmall}</p>
      )}
      {error && <Alert tone="danger">{error}</Alert>}
      <div className="flex gap-2">
        <Button variant="primary" size="sm" icon="swap" busy={busy} disabled={busy || !change || tooMany} onClick={() => void submit()}>
          {t.exchangeSubmit}
        </Button>
        <Button variant="ghost" size="sm" disabled={busy} onClick={onClose}>
          {t.cancel}
        </Button>
      </div>
    </div>
  );
}

/** Discs of a stack: grows slowly with the count (1 to 7) */
const discsFor = (count: number) => Math.min(7, Math.max(1, Math.ceil(Math.log2(Math.abs(count) + 1))));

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
 * coin held, largest first, the count and name below. Empty kinds are left
 * out. Below the stacks the total value in the main coin of each currency.
 * With `before` the stacks show a change to `purse`: what comes on top or
 * goes away stands out (`shares.late.css`); null when the coins before are
 * not known.
 */
export function CoinStacks({ purse, before, book, labels: t, lang, noTotal = false }: Omit<CoinPurseProps, 'onExchange'> & { before?: Purse | null; noTotal?: boolean }) {
  const lines = purseLines({ ...purse, ...before }, book);
  const totals = purseTotals(lines, t, lang);
  const compared = !!before && lines.some((line) => (purse[line.key] ?? 0) !== (before[line.key] ?? 0));
  return (
    <div className="space-y-4">
      <ul className="realm-coin-stacks" data-compared={compared || undefined}>
        {lines.map((line) => {
          const name = line.currency && line.coin ? coinName(line.currency, line.coin, t) : t.unknownCoin;
          const tone = line.coin?.icon.kind === 'set' ? line.coin.icon.tone : 'neutral';
          const count = purse[line.key] ?? 0;
          const start = before === undefined ? count : (before?.[line.key] ?? 0);
          const change = count - start;
          const stay = Math.min(count, start) > 0 ? discsFor(Math.min(count, start)) : 0;
          // A change too small for a disc of its own marks the one on top
          const discs = change === 0 ? stay : Math.max(stay, discsFor(Math.max(count, start)));
          const marked = Math.min(stay, discs - 1);
          return (
            <li key={line.key} className={`realm-coin-stack realm-coin--${tone}`} data-change={change === 0 ? undefined : change > 0 ? 'more' : 'less'}>
              {change !== 0 && <span className="realm-coin-stack__change realm-num">{change.toLocaleString(lang, { signDisplay: 'exceptZero' })}</span>}
              <span className="realm-coin-stack__discs" aria-hidden="true">
                {Array.from({ length: discs }, (_, index) => (
                  <span key={index} className="realm-coin-stack__disc" data-new={change !== 0 && index >= marked ? 'true' : undefined} />
                ))}
              </span>
              {before !== null && <span className="realm-num text-xl font-bold text-heading">{count.toLocaleString(lang)}</span>}
              <span className="text-2xs text-fg-muted">{name}</span>
              {compared && (
                // Also without a change, unseen: the numbers of all stacks stand on one line
                <span className={change === 0 ? 'invisible text-2xs' : 'text-2xs text-fg-muted'} aria-hidden={change === 0}>
                  {formatMessage(t.before, { count: start.toLocaleString(lang) })}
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
