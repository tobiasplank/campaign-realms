/**
 * Coins of a holder as stacks in their metal, one currency at a time (plan
 * 20261221_plan_next_stage/06_text_items.md): the same view in a
 * character's inventory, the party chest and the inventory of NPCs.
 */
import { useState } from 'react';
import ActionMenu from '../../base/ActionMenu';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/items';
import type { Currency, CurrencyBook, Purse } from '../../../lib/campaign/currency';
import { CoinStacks } from './CoinPurse';
import { currencyName, purseLines } from './labels';

type Labels = TranslationDictionary['currencies'];

export interface CurrencyChoice {
  /** Currencies in use or held */
  currencies: Currency[];
  current: Currency | null;
  choose: (id: string) => void;
  /** Coins of the chosen currency; null without any */
  shown: Purse | null;
}

/** The chosen currency; falls back to the first held one */
export function useCurrencyChoice(coins: Purse, book: CurrencyBook): CurrencyChoice {
  const [choice, choose] = useState<string | null>(null);
  const held = [...new Set(purseLines(coins, book).map((line) => line.currency?.id ?? ''))];
  const currencies = book.currencies.filter((currency) => !currency.coins.every((coin) => coin.archived) || held.includes(currency.id));
  const id = choice && currencies.some((currency) => currency.id === choice) ? choice : (held[0] ?? currencies[0]?.id ?? '');
  const shown = Object.fromEntries(Object.entries(coins).filter(([key]) => key.startsWith(`${id}:`)));
  return { currencies, current: currencies.find((currency) => currency.id === id) ?? null, choose, shown: Object.values(shown).some((count) => count > 0) ? shown : null };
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

interface PurseViewProps {
  coins: Purse;
  book: CurrencyBook;
  labels: Labels;
  lang: string;
}

export default function PurseView({ coins, book, labels, lang }: PurseViewProps) {
  const choice = useCurrencyChoice(coins, book);
  return (
    <div className="space-y-2">
      <CurrencyMenu choice={choice} labels={labels} />
      {choice.shown ? <CoinStacks purse={choice.shown} book={book} labels={labels} lang={lang} /> : <p className="text-xs text-fg-muted">{labels.noCoins}</p>}
    </div>
  );
}
