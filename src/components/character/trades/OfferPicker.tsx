/**
 * Coins, items and papers a character puts into a gift or a trade (redesign
 * step 19): a row with a count for the main coin and, on request, the
 * others, below them the items with search and filter words, a few at a
 * time. A container goes along with what lies in it, if wanted.
 */
import { Fragment, useMemo, useState } from 'react';
import Button from '../../base/Button';
import { later } from '../../base/Later';
import NumberStepper from '../../base/NumberStepper';
import PictureRow from '../../base/PictureRow';
import SearchField from '../../base/SearchField';
import SegmentedControl from '../../base/SegmentedControl';
import SelectField from '../../base/SelectField';
import Toggle from '../../base/Toggle';
import CoinMark from '../../campaign/currency/CoinMark';
import { coinMetal, purseLines } from '../../campaign/currency/labels';
import { itemsText } from '../../campaign/distribution/shared';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/documents';
import '../../../i18n/parts/items';
import '../../../i18n/parts/trades';
import { mainCoin } from '../../../lib/campaign/currency';
import type { HeldItem, Holdings, TransferLine } from '../../../lib/campaign/inventory';
import { countOf, hasContents, ITEM_FILTERS, ITEM_SORTS, lineKey, pickItems, withCoinCount, withContents, withItemCount, type ItemFilter, type ItemSort } from '../../../lib/campaign/offerPicker';
import { formatMessage } from '../../../lib/ui/format';
import '../../../styles/campaign.css';
import type { TradeGoods } from './goods';
import type { TradePapersProps } from './TradePapers';

const TradePapers = later(() => import('./TradePapers'), { spinner: true });

/** Items shown before "Show all" */
const VISIBLE = 6;
/** From so many on a number of items is typed as well, as coins always are */
const TYPED_FROM = 20;

interface OfferPickerProps {
  source: Holdings;
  value: TransferLine;
  onChange: (line: TransferLine) => void;
  goods: TradeGoods;
  /** Papers may lie beside the goods; null where they can't */
  papers: Omit<TradePapersProps, 'query' | 'dictionary'> | null;
  dictionary: TranslationDictionary;
  lang: string;
}

export default function OfferPicker({ source, value, onChange, goods, papers, dictionary, lang }: OfferPickerProps) {
  const t = dictionary.trades;
  const { labelOf, categoryOf, detailOf, contentsOf } = goods;
  const [text, setText] = useState('');
  const [filter, setFilter] = useState<ItemFilter | 'paper'>('all');
  const [sort, setSort] = useState<ItemSort>('name');
  const [showAll, setShowAll] = useState(false);
  const [moreCoins, setMoreCoins] = useState(false);
  const coins = purseLines(source.coins, goods.book).flatMap(({ key, count, currency, coin }) => (currency && coin && count > 0 ? [{ key, count, currency, coin }] : []));
  const main = coins.find(({ currency, coin }) => mainCoin(currency)?.id === coin.id) ?? coins[0];
  const shownCoins = moreCoins ? coins : coins.filter((line) => line === main || value.coins[line.key]);
  const matches = useMemo(() => (filter === 'paper' ? [] : pickItems(source.items, { text, filter, sort }, labelOf, categoryOf, lang)), [source.items, text, filter, sort, labelOf, categoryOf, lang]);
  // What was chosen stays in sight, also below the first few
  const shown = showAll || text ? matches : matches.filter((item, index) => index < VISIBLE || countOf(value, item) > 0);
  const filters = [...ITEM_FILTERS, ...(papers ? (['paper'] as const) : [])];

  /** What lies in the chosen pieces of a container follows their number once it goes along */
  const setCount = (item: HeldItem, count: number) => {
    const before = contentsOf(item, countOf(value, item));
    const along = before.length > 0 && hasContents(value, source.items, before);
    const next = withItemCount(value, item, count);
    onChange(along ? withContents(withContents(next, source.items, before, false), source.items, contentsOf(item, count), true) : next);
  };
  const stepper = (name: string, count: number, max: number, change: (count: number) => void, typeable = max > TYPED_FROM) => (
    <NumberStepper value={count} min={0} max={max} typeable={typeable} onChange={change} label={name} decreaseLabel={formatMessage(t.less, { item: name })} increaseLabel={formatMessage(t.more, { item: name })} />
  );
  const held = (count: number) => formatMessage(t.held, { count: count.toLocaleString(lang) });

  return (
    <div className="space-y-6">
      {coins.length > 0 && (
        <section className="space-y-2">
          <h3 className="font-serif text-xl font-semibold text-heading">{t.coins}</h3>
          <ul className="realm-surface realm-list-rule realm-picture-rows">
            {shownCoins.map(({ key, count, currency, coin }) => {
              const name = coinMetal(currency, coin, dictionary.currencies);
              return <PictureRow key={key} picture={<CoinMark coin={coin} />} name={name} detail={held(count)} end={stepper(name, value.coins[key] ?? 0, count, (next) => onChange(withCoinCount(value, key, next, count)), true)} />;
            })}
          </ul>
          {!moreCoins && shownCoins.length < coins.length && (
            <Button size="sm" variant="ghost" onClick={() => setMoreCoins(true)}>
              {t.moreCoins}
            </Button>
          )}
        </section>
      )}

      {(source.items.length > 0 || papers) && (
        <section className="space-y-3">
          <h3 className="font-serif text-xl font-semibold text-heading">{t.items}</h3>
          <div className="flex flex-wrap items-center gap-3">
            <SearchField label={t.search} hideLabel value={text} onChange={setText} placeholder={t.search} clearLabel={dictionary.ui.clearSearch} className="w-full sm:w-auto sm:flex-1" />
            {source.items.length > 1 && <SelectField label={t.sort} hideLabel value={sort} onChange={setSort} options={ITEM_SORTS.map((option) => ({ value: option, label: t.sorts[option] }))} className="w-44" />}
          </div>
          <SegmentedControl className="realm-segmented--filter" label={t.filter} value={filter} onChange={setFilter} options={filters.map((option) => ({ value: option, label: t.filters[option] }))} />
          {filter !== 'paper' &&
            (matches.length === 0 ? (
              <p className="py-3 text-center text-sm text-fg-secondary">{t.noMatches}</p>
            ) : (
              <ul className="realm-surface realm-list-rule realm-picture-rows">
                {shown.map((item) => {
                  const count = countOf(value, item);
                  const name = labelOf(item);
                  const inside = contentsOf(item, count);
                  const along = hasContents(value, source.items, inside);
                  return (
                    <Fragment key={lineKey(item)}>
                      <PictureRow
                        picture={goods.pictureOf(item)}
                        name={name}
                        detail={[held(item.quantity), detailOf(item)].filter(Boolean).join(' · ')}
                        end={
                          count > 0 ? (
                            stepper(name, count, item.quantity, (next) => setCount(item, next))
                          ) : (
                            <Button size="sm" variant="secondary" icon="plus" aria-label={formatMessage(t.add, { item: name })} onClick={() => setCount(item, 1)} />
                          )
                        }
                      />
                      {inside.length > 0 && (
                        <li>
                          <Toggle
                            className="flex-1"
                            label={t.withContents}
                            description={along ? formatMessage(t.contentsLoose, { items: itemsText(inside, labelOf, lang) }) : itemsText(inside, labelOf, lang)}
                            checked={along}
                            onChange={(on) => onChange(withContents(value, source.items, inside, on))}
                          />
                        </li>
                      )}
                    </Fragment>
                  );
                })}
              </ul>
            ))}
          {filter !== 'paper' && !text && matches.length > VISIBLE && (
            <Button size="sm" variant="ghost" onClick={() => setShowAll(!showAll)}>
              {showAll ? t.showFewer : formatMessage(t.showAll, { count: matches.length })}
            </Button>
          )}
          {/* Stays while other words are chosen: what was laid down is kept there */}
          {papers && (
            <div hidden={filter !== 'all' && filter !== 'paper'}>
              <TradePapers {...papers} query={text} dictionary={dictionary} />
            </div>
          )}
        </section>
      )}
    </div>
  );
}
