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
import { activeCoins, exchangeCoins, splitCoinKey, type CurrencyBook, type Purse } from '../../../lib/campaign/currency';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import CoinIcon from './CoinIcon';
import { coinAbbr, coinName, currencyName, formatPurse, purseLines } from './labels';

interface CoinPurseProps {
  purse: Purse;
  book: CurrencyBook;
  labels: TranslationDictionary['currencies'];
  lang: string;
  onExchange?: (coins: Purse) => Promise<void>;
  /** Only the coins of this currency (the inventory's currency picker) */
  currencyId?: string;
}

export default function CoinPurse({ purse, book, labels: t, lang, onExchange, currencyId: only }: CoinPurseProps) {
  const [exchanging, setExchanging] = useState(false);
  const lines = purseLines(purse, book).filter((line) => only === undefined || (line.currency?.id ?? '') === only);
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
