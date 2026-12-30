/**
 * Coins of a holder in their metal, one currency at a time (plan
 * 20261221_plan_next_stage/06_text_items.md): the same view in a
 * character's inventory, the party chest and the inventory of NPCs.
 */
import { useState } from 'react';
import SelectField from '../../base/SelectField';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/items';
import { viewPurse, type CurrencyBook, type Purse } from '../../../lib/campaign/currency';
import { formatMessage } from '../../../lib/ui/format';
import CoinIcon from './CoinIcon';
import { purseTotals } from './CoinPurse';
import { coinMetal, currencyName, purseLines } from './labels';
import '../../../styles/play.css';

type Labels = TranslationDictionary['currencies'];

export type CurrencyChoice = ReturnType<typeof viewPurse> & { choose: (id: string) => void };

export function useCurrencyChoice(coins: Purse, book: CurrencyBook): CurrencyChoice {
  const [choice, choose] = useState<string | null>(null);
  return { ...viewPurse(coins, book, choice), choose };
}

/** The currencies to choose from; nothing where there is only one */
export function CurrencyMenu({ choice: { currencies, current, choose }, labels: t }: { choice: CurrencyChoice; labels: Labels }) {
  if (!current || currencies.length < 2) return null;
  return <SelectField label={t.chooseCurrency} hideLabel value={current.id} onChange={choose} options={currencies.map((currency) => ({ value: currency.id, label: currencyName(currency, t) }))} />;
}

interface ChosenCoinsProps {
  choice: CurrencyChoice;
  book: CurrencyBook;
  labels: Labels;
  lang: string;
}

/** The coins of the chosen currency, their value together and a line that names the others that are held too */
export function ChosenCoins({ choice: { shown, others }, book, labels: t, lang }: ChosenCoinsProps) {
  const lines = purseLines(shown, book);
  const total = lines.length > 1 ? purseTotals(lines, t, lang)[0] : null;
  return (
    <>
      {lines.length > 0 ? (
        <ul className="flex flex-wrap gap-x-7 gap-y-3">
          {lines.map((line) => (
            <li key={line.key} className="flex items-center gap-2.5">
              {line.coin?.icon.kind === 'image' ? <CoinIcon icon={line.coin.icon} className="text-2xl" /> : <span className={`realm-coin-disc realm-coin--${line.coin?.icon.kind === 'set' ? line.coin.icon.tone : 'neutral'}`} aria-hidden="true" />}
              <span>
                <span className="realm-num block text-2xl leading-none text-heading">{line.count.toLocaleString(lang)}</span>
                <span className="block text-2xs leading-tight text-fg-muted">{line.currency && line.coin ? coinMetal(line.currency, line.coin, t) : t.unknownCoin}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-fg-muted">{t.noCoins}</p>
      )}
      {(total || others.length > 0) && (
        <p className="text-2xs text-fg-muted">
          {[
            ...(total ? [`${t.totalValue}: ${total.text}`] : []),
            ...(others.length > 0 ? [formatMessage(t.otherCoins, { currencies: new Intl.ListFormat(lang).format(others.map((currency) => currencyName(currency, t))) })] : []),
          ].join(' · ')}
        </p>
      )}
    </>
  );
}

export default function PurseView({ coins, ...rest }: Omit<ChosenCoinsProps, 'choice'> & { coins: Purse }) {
  const choice = useCurrencyChoice(coins, rest.book);
  return (
    <div className="space-y-3">
      <CurrencyMenu choice={choice} labels={rest.labels} />
      <ChosenCoins choice={choice} {...rest} />
    </div>
  );
}
