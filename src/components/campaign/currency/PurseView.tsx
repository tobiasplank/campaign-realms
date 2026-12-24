/**
 * Coins of a holder as stacks in their metal, one currency at a time (plan
 * 20261221_plan_next_stage/06_text_items.md): the same view in a
 * character's inventory, the party chest and the inventory of NPCs.
 */
import { useState } from 'react';
import ActionMenu from '../../base/ActionMenu';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/items';
import { viewPurse, type CurrencyBook, type Purse } from '../../../lib/campaign/currency';
import { formatMessage } from '../../../lib/ui/format';
import { CoinStacks } from './CoinPurse';
import { currencyName } from './labels';

type Labels = TranslationDictionary['currencies'];

export type CurrencyChoice = ReturnType<typeof viewPurse> & { choose: (id: string) => void };

export function useCurrencyChoice(coins: Purse, book: CurrencyBook): CurrencyChoice {
  const [choice, choose] = useState<string | null>(null);
  return { ...viewPurse(coins, book, choice), choose };
}

export function CurrencyMenu({ choice: { currencies, current, choose }, labels: t }: { choice: CurrencyChoice; labels: Labels }) {
  if (!current) return null;
  return (
    <ActionMenu
      label={t.chooseCurrency}
      align="left"
      trigger={{ icon: 'chevron-down', className: 'realm-btn realm-btn--ghost realm-btn--sm', text: currencyName(current, t) }}
      items={currencies.map((currency) => ({ id: currency.id, label: currencyName(currency, t), selected: currency.id === current.id, onSelect: () => choose(currency.id) }))}
    />
  );
}

interface ChosenCoinsProps {
  choice: CurrencyChoice;
  book: CurrencyBook;
  labels: Labels;
  lang: string;
}

/** The coins of the chosen currency, and a line that names the others that are held too */
export function ChosenCoins({ choice: { shown, others }, book, labels: t, lang }: ChosenCoinsProps) {
  return (
    <>
      {Object.keys(shown).length > 0 ? <CoinStacks purse={shown} book={book} labels={t} lang={lang} /> : <p className="text-xs text-fg-muted">{t.noCoins}</p>}
      {others.length > 0 && (
        <p className="text-xs text-fg-secondary">{formatMessage(t.otherCoins, { currencies: new Intl.ListFormat(lang).format(others.map((currency) => currencyName(currency, t))) })}</p>
      )}
    </>
  );
}

export default function PurseView({ coins, ...rest }: Omit<ChosenCoinsProps, 'choice'> & { coins: Purse }) {
  const choice = useCurrencyChoice(coins, rest.book);
  return (
    <div className="space-y-2">
      <CurrencyMenu choice={choice} labels={rest.labels} />
      <ChosenCoins choice={choice} {...rest} />
    </div>
  );
}
