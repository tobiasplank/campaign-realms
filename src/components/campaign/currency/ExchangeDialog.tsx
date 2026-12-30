/**
 * Changing coins within one currency at their fixed values (plan
 * 20261221_plan_next_stage/06_text_items.md, phase P2c), as a window of the
 * sheet (redesign, stage 6): which coins to give and how many, which to get,
 * and what comes out before anything is booked.
 */
import { useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Dialog from '../../base/Dialog';
import SegmentedControl from '../../base/SegmentedControl';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/items';
import { activeCoins, exchangeCoins, splitCoinKey, type CurrencyBook, type Purse } from '../../../lib/campaign/currency';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import AmountStepper from '../../play/AmountStepper';
import { coinName, currencyName, formatPurse, purseLines } from './labels';

interface ExchangeDialogProps {
  /** Coins of one currency */
  purse: Purse;
  book: CurrencyBook;
  dictionary: TranslationDictionary;
  lang: string;
  onExchange: (coins: Purse) => Promise<void>;
  onClose: () => void;
}

export default function ExchangeDialog({ purse, book, dictionary, lang, onExchange, onClose }: ExchangeDialogProps) {
  const t = dictionary.currencies;
  const play = dictionary.characters.play;
  const held = purseLines(purse, book).flatMap((line) => (line.currency && line.coin ? [{ key: line.key, count: line.count, currency: line.currency, coin: line.coin }] : []));
  const [from, setFrom] = useState(held[0]?.key ?? '');
  const [count, setCount] = useState<number | null>(1);
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  const chosen = held.find((line) => line.key === from);
  const coinId = splitCoinKey(from)?.coinId;
  const targets = chosen ? activeCoins(chosen.currency).filter((coin) => coin.id !== coinId) : [];
  const target = targets.some((coin) => coin.id === to) ? to : (targets[0]?.id ?? '');
  const change = chosen && coinId && count ? exchangeCoins(chosen.currency, coinId, count, target) : null;
  const part = (sign: 1 | -1): Purse => Object.fromEntries(Object.entries(change ?? {}).flatMap(([key, value]) => (value * sign > 0 ? [[key, value * sign]] : [])));

  const submit = async () => {
    if (!change || busy) return;
    setBusy(true);
    setError(false);
    try {
      await onExchange(change);
      showToast(t.exchangeDone);
      onClose();
    } catch (err) {
      console.error('[inventory] Exchange failed:', err instanceof Error ? err.name : 'unknown');
      setError(true);
      setBusy(false);
    }
  };

  return (
    <Dialog open title={t.exchange} onClose={onClose} closeLabel={dictionary.ui.close} size="sm">
      <div className="space-y-5">
        {chosen && <p className="text-xs text-fg-muted">{currencyName(chosen.currency, t)}</p>}
        <section>
          <h3 className="font-serif text-lg font-semibold text-heading">{t.exchangeFrom}</h3>
          <SegmentedControl
            label={t.exchangeFrom}
            value={from}
            onChange={(next) => {
              setFrom(next);
              setCount((now) => Math.min(now ?? 1, purse[next] ?? 1));
            }}
            options={held.map((line) => ({ value: line.key, label: coinName(line.currency, line.coin, t) }))}
            className="mb-3"
          />
          <AmountStepper value={count} onChange={setCount} onEnter={() => void submit()} max={chosen?.count ?? 1} label={t.exchangeCount} downLabel={play.amountDown} upLabel={play.amountUp} />
          {chosen && <p className="mt-1 text-center text-2xs text-fg-muted">{formatMessage(t.exchangeHeld, { count: chosen.count.toLocaleString(lang) })}</p>}
        </section>
        {chosen && (
          <section>
            <h3 className="font-serif text-lg font-semibold text-heading">{t.exchangeTo}</h3>
            <SegmentedControl label={t.exchangeTo} value={target} onChange={setTo} options={targets.map((coin) => ({ value: coin.id, label: coinName(chosen.currency, coin, t) }))} />
          </section>
        )}
        <p className="min-h-12 text-sm text-fg" aria-live="polite">
          {change ? formatMessage(t.exchangePreview, { give: formatPurse(part(-1), book, t, lang), receive: formatPurse(part(1), book, t, lang) }) : count !== null && <span className="text-fg-muted">{t.exchangeTooSmall}</span>}
        </p>
        {error && <Alert tone="danger">{t.exchangeFailed}</Alert>}
        <div className="space-y-2 text-center">
          <Button variant="primary" className="w-full max-w-80" busy={busy} disabled={busy || !change} onClick={() => void submit()}>
            {t.exchangeSubmit}
          </Button>
          <p className="text-left text-2xs text-fg-muted">{t.exchangeHint}</p>
        </div>
      </div>
    </Dialog>
  );
}
