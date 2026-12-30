/** A currency in the campaign settings (phase P2c): its name, its exchange rate and what its coins are worth */
import NumberField from '../../base/NumberField';
import Button from '../../base/Button';
import TextField from '../../base/TextField';
import type { TranslationDictionary } from '../../../i18n/en';
import { CURRENCY_LIMITS, STANDARD_CURRENCY, activeCoins, type Currency } from '../../../lib/campaign/currency';
import { formatMessage } from '../../../lib/ui/format';
import { coinAbbr, smallestCoin } from './labels';
import '../../../styles/campaign-setup.css';

type Labels = TranslationDictionary['currencies'];

/** "1 PP is 1000 CP" or, for own currencies, "1 CR is 12 LF = 300 CP" */
export function Conversion({ currency, t, lang }: { currency: Currency; t: Labels; lang: string }) {
  const standard = currency.id === STANDARD_CURRENCY;
  const unit = smallestCoin(currency);
  const lines = activeCoins(currency)
    .filter((coin) => coin.value > 1 || !standard)
    .sort((a, b) => b.value - a.value)
    .map((coin) => {
      const worth = [];
      if (coin.value > 1 && unit) worth.push(`${coin.value.toLocaleString(lang)} ${coinAbbr(currency, unit, t)}`);
      if (!standard) worth.push(`${((coin.value * currency.rate.copper) / currency.rate.units).toLocaleString(lang, { maximumFractionDigits: 2 })} ${t.coins.cp.abbr}`);
      return { id: coin.id, text: formatMessage(t.conversionLine, { coin: `1 ${coinAbbr(currency, coin, t)}`, worth: worth.join(' = ') }) };
    });
  if (lines.length === 0) return null;
  return (
    <ul className="realm-setup-worth">
      {lines.map((line) => (
        <li key={line.id}>{line.text}</li>
      ))}
    </ul>
  );
}

interface CurrencyViewProps {
  currency: Currency;
  onChange: (next: Currency) => void;
  /** Only while it was never saved: characters may hold its coins afterwards */
  onRemove: (() => void) | null;
  t: Labels;
  lang: string;
}

export default function CurrencyView({ currency, onChange, onRemove, t, lang }: CurrencyViewProps) {
  const standard = currency.id === STANDARD_CURRENCY;
  const unit = smallestCoin(currency);
  const unitAbbr = unit ? coinAbbr(currency, unit, t) : '';
  const copperAbbr = t.coins.cp.abbr;
  return (
    <div className="space-y-6">
      <TextField label={t.currencyName} value={currency.name ?? ''} onChange={(name) => onChange({ ...currency, name })} placeholder={standard ? t.standardName : undefined} maxLength={CURRENCY_LIMITS.name} hint={standard ? t.standardHint : undefined} />
      {!standard && unit && (
        <section className="space-y-2" aria-labelledby="currency-rate">
          <h3 id="currency-rate" className="realm-setup-heading">{t.rate}</h3>
          <div className="realm-setup-pair">
            <NumberField label={formatMessage(t.rateUnits, { unit: unitAbbr })} value={currency.rate.units} onChange={(units) => onChange({ ...currency, rate: { ...currency.rate, units: units ?? 1 } })} min={1} max={CURRENCY_LIMITS.rate} />
            <NumberField label={formatMessage(t.rateCopper, { copperAbbr })} value={currency.rate.copper} onChange={(copper) => onChange({ ...currency, rate: { ...currency.rate, copper: copper ?? 1 } })} min={1} max={CURRENCY_LIMITS.rate} />
          </div>
          <p className="realm-setup-note">{formatMessage(t.rateHint, { units: currency.rate.units, unit: unitAbbr, copper: currency.rate.copper, copperAbbr })}</p>
        </section>
      )}
      <section className="space-y-2" aria-labelledby="currency-worth">
        <h3 id="currency-worth" className="realm-setup-heading">{t.conversion}</h3>
        <Conversion currency={currency} t={t} lang={lang} />
      </section>
      {onRemove && (
        <div className="flex justify-center">
          <Button variant="danger" onClick={onRemove}>
            {t.removeCurrency}
          </Button>
        </div>
      )}
    </div>
  );
}
