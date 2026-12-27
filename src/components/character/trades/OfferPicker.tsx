/**
 * Coins and items a character puts into a gift or a trade: the chosen
 * things on top, below the coins it holds and a searchable, filterable and
 * sortable list of its items that shows a few at a time.
 */
import { useMemo, useState } from 'react';
import Icon from '../../base/Icon';
import NumberField from '../../base/NumberField';
import NumberStepper from '../../base/NumberStepper';
import SearchField from '../../base/SearchField';
import SegmentedControl from '../../base/SegmentedControl';
import SelectField from '../../base/SelectField';
import CoinIcon from '../../campaign/currency/CoinIcon';
import { coinAbbr, coinName, purseLines } from '../../campaign/currency/labels';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/items';
import '../../../i18n/parts/trades';
import type { CurrencyBook } from '../../../lib/campaign/currency';
import type { HeldItem, Holdings, TransferLine } from '../../../lib/campaign/inventory';
import { countOf, ITEM_FILTERS, ITEM_SORTS, lineKey, pickItems, withCoinCount, withItemCount, type ItemFilter, type ItemSort } from '../../../lib/campaign/offerPicker';
import { formatMessage } from '../../../lib/ui/format';

/** Items shown before "Show all" */
const VISIBLE = 6;

interface OfferPickerProps {
  source: Holdings;
  value: TransferLine;
  onChange: (line: TransferLine) => void;
  book: CurrencyBook;
  labelOf: (item: HeldItem) => string;
  categoryOf: (item: HeldItem) => Exclude<ItemFilter, 'all'>;
  dictionary: TranslationDictionary;
  lang: string;
}

export default function OfferPicker({ source, value, onChange, book, labelOf, categoryOf, dictionary, lang }: OfferPickerProps) {
  const t = dictionary.trades;
  const c = dictionary.currencies;
  const [text, setText] = useState('');
  const [filter, setFilter] = useState<ItemFilter>('all');
  const [sort, setSort] = useState<ItemSort>('name');
  const [showAll, setShowAll] = useState(false);
  const coins = purseLines(source.coins, book).filter((line) => line.currency && line.coin && line.count > 0);
  const matches = useMemo(() => pickItems(source.items, { text, filter, sort }, labelOf, categoryOf, lang), [source.items, text, filter, sort, labelOf, categoryOf, lang]);
  const shown = showAll || text ? matches : matches.slice(0, VISIBLE);
  const chosen = source.items.filter((item) => countOf(value, item) > 0);

  const stepper = (item: HeldItem) => (
    <NumberStepper
      value={countOf(value, item)}
      min={0}
      max={item.quantity}
      onChange={(count) => onChange(withItemCount(value, item, count))}
      label={labelOf(item)}
      decreaseLabel={formatMessage(t.less, { item: labelOf(item) })}
      increaseLabel={formatMessage(t.more, { item: labelOf(item) })}
    />
  );

  return (
    <div className="space-y-4">
      {coins.length > 0 && (
        <fieldset className="space-y-2">
          <legend className="text-2xs font-semibold uppercase tracking-wider text-fg-muted">{t.coins}</legend>
          <div className="grid gap-2 grid-cols-2 sm:grid-cols-3">
            {coins.map((line) => (
              <div key={line.key} className="flex items-end gap-2">
                <CoinIcon icon={line.coin!.icon} />
                <NumberField
                  label={`${coinAbbr(line.currency!, line.coin!, c)} (${formatMessage(t.held, { count: line.count.toLocaleString(lang) })})`}
                  value={value.coins[line.key] ?? null}
                  onChange={(count) => onChange(withCoinCount(value, line.key, count ?? 0, line.count))}
                  min={0}
                  max={line.count}
                  optional
                  className="flex-1"
                />
                <span className="sr-only">{coinName(line.currency!, line.coin!, c)}</span>
              </div>
            ))}
          </div>
        </fieldset>
      )}

      {chosen.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-2xs font-semibold uppercase tracking-wider text-fg-muted">{t.chosen}</p>
          <ul className="space-y-1">
            {chosen.map((item) => (
              <li key={lineKey(item)} className="flex items-center justify-between gap-2 rounded-md bg-surface-sunken px-2.5 py-1.5 text-xs">
                <span className="min-w-0">
                  <span className="block truncate text-fg">{labelOf(item)}</span>
                  {'name' in item && item.text && <span className="block truncate text-2xs text-fg-muted">{item.text}</span>}
                </span>
                {stepper(item)}
              </li>
            ))}
          </ul>
        </div>
      )}

      {source.items.length > 0 && (
        <div className="space-y-2">
          <p className="text-2xs font-semibold uppercase tracking-wider text-fg-muted">{t.items}</p>
          <div className="flex flex-wrap items-end gap-2">
            <SearchField label={t.search} hideLabel value={text} onChange={setText} placeholder={t.search} clearLabel={dictionary.ui.clearSearch} className="flex-1 min-w-48" />
            <SelectField label={t.sort} value={sort} onChange={setSort} options={ITEM_SORTS.map((option) => ({ value: option, label: t.sorts[option] }))} className="w-40" />
          </div>
          <SegmentedControl label={t.filter} value={filter} onChange={setFilter} options={ITEM_FILTERS.map((option) => ({ value: option, label: t.filters[option] }))} />
          {matches.length === 0 ? (
            <p className="py-3 text-center text-xs text-fg-muted">{t.noMatches}</p>
          ) : (
            <ul className="divide-y divide-line-subtle text-xs">
              {shown.map((item) => (
                <li key={lineKey(item)} className="flex items-center justify-between gap-2 py-1.5">
                  <span className="min-w-0">
                    <span className="block truncate text-fg">{labelOf(item)}</span>
                    <span className="block truncate text-2xs text-fg-muted">
                      {formatMessage(t.held, { count: item.quantity })}
                      {/* Two text items may share a name */}
                      {'name' in item && item.text ? ` · ${item.text}` : ''}
                    </span>
                  </span>
                  {countOf(value, item) > 0 ? (
                    stepper(item)
                  ) : (
                    <button type="button" className="realm-btn realm-btn--ghost realm-btn--sm" onClick={() => onChange(withItemCount(value, item, 1))}>
                      <Icon name="plus" />
                      {t.add}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {!text && matches.length > VISIBLE && (
            <button type="button" className="realm-details-link" onClick={() => setShowAll((all) => !all)}>
              {showAll ? t.showFewer : formatMessage(t.showAll, { count: matches.length })}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
