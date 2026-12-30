/**
 * Coins being entered (redesign step 19): an amount and which coin, more
 * kinds on request. Only coins of one currency; the parent gives another
 * `key` when the currency changes.
 */
import { useState } from 'react';
import Button from '../../base/Button';
import NumberField from '../../base/NumberField';
import SelectField from '../../base/SelectField';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/items';
import '../../../i18n/parts/players';
import '../../../styles/campaign.css';
import { CURRENCY_LIMITS, activeCoins, coinKey, mainCoin, type Currency } from '../../../lib/campaign/currency';
import { formatMessage } from '../../../lib/ui/format';
import { coinMetal } from '../currency/labels';

type Amounts = Record<string, number | null>;

interface CoinAmountsProps {
  currency: Currency;
  /** By coin key */
  values: Readonly<Amounts>;
  onChange: (values: Amounts) => void;
  /** What the amount means: for everyone, to share out */
  label: string;
  /** Labels only for screen readers, where the row says it already */
  hideLabel?: boolean;
  t: TranslationDictionary['distribution'];
  c: TranslationDictionary['currencies'];
}

export default function CoinAmounts({ currency, values, onChange, label, hideLabel = false, t, c }: CoinAmountsProps) {
  const coins = [...activeCoins(currency)].sort((a, b) => b.value - a.value).map((coin) => ({ key: coinKey(currency.id, coin.id), name: coinMetal(currency, coin, c) }));
  const main = mainCoin(currency);
  const [shown, setShown] = useState<readonly string[]>(() => {
    const entered = coins.filter(({ key }) => values[key] != null).map(({ key }) => key);
    return entered.length > 0 ? entered : [main ? coinKey(currency.id, main.id) : coins[0]?.key].filter((key) => key !== undefined);
  });
  const free = coins.filter(({ key }) => !shown.includes(key));
  const without = (key: string): Amounts => Object.fromEntries(Object.entries(values).filter(([entry]) => entry !== key));
  const change = (key: string, next: string) => {
    setShown(shown.map((entry) => (entry === key ? next : entry)));
    onChange({ ...without(key), [next]: values[key] ?? null });
  };

  return (
    <div className="space-y-2">
      {shown.map((key, index) => {
        const name = coins.find((coin) => coin.key === key)?.name ?? '';
        const quiet = hideLabel || index > 0;
        return (
          <div key={index} className="realm-coin-amount grid max-w-md grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-3">
            <NumberField label={quiet ? `${label}: ${name}` : label} hideLabel={quiet} value={values[key] ?? null} onChange={(value) => onChange({ ...values, [key]: value })} min={0} max={CURRENCY_LIMITS.count} optional />
            <SelectField label={t.coin} hideLabel={quiet} value={key} onChange={(next) => change(key, next)} options={coins.filter((coin) => coin.key === key || !shown.includes(coin.key)).map((coin) => ({ value: coin.key, label: coin.name }))} />
            {shown.length > 1 && (
              <Button
                size="sm"
                variant="ghost"
                icon="close"
                aria-label={formatMessage(t.remove, { item: name })}
                onClick={() => {
                  setShown(shown.filter((entry) => entry !== key));
                  onChange(without(key));
                }}
              />
            )}
          </div>
        );
      })}
      {free.length > 0 && (
        <Button size="sm" variant="ghost" onClick={() => setShown([...shown, free[0].key])}>
          {t.moreCoins}
        </Button>
      )}
    </div>
  );
}
