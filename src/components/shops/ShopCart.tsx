/**
 * The cart of a shop (phase H; redesign): who trades, what goes over the
 * counter, haggling, what it costs and what the purse holds afterwards.
 * "Pay" sends the request, which a DM browser books.
 */
import { Fragment } from 'react';
import { CoinStacks } from '../campaign/currency/CoinPurse';
import { formatPurse } from '../campaign/currency/labels';
import { paperName } from '../character/trades/paperName';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Icon from '../base/Icon';
import NumberStepper from '../base/NumberStepper';
import PictureRow from '../base/PictureRow';
import SelectField from '../base/SelectField';
import Tag from '../base/Tag';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/documents';
import '../../i18n/parts/items';
import '../../i18n/parts/shops';
import { STANDARD_CURRENCY, currencyOf, purseValue } from '../../lib/campaign/currency';
import { defaultStage } from '../../lib/items/conditions';
import { shopUsable, type OpenShop } from '../../lib/shops';
import { haggleOutcome } from '../../lib/shops/haggled';
import { buyPrice, haggleKey, paperHaggleKey, paperPrice, sellPrice } from '../../lib/shops/order';
import { formatMessage } from '../../lib/ui/format';
import { OCCUPIED } from '../../lib/ui/occupied';
import '../../styles/campaign.css';
import '../../styles/shops.css';
import styles from '../../styles/shares.late.css?url';
import ItemPicture from './ItemPicture';
import { priceLabel, stageLabel, type ShopContext } from './context';
import type { Protection } from './useProtection';
import { heldKey, shiftOf, type CustomerState } from './useCustomer';

export { styles };

interface ShopCartProps {
  shop: OpenShop;
  customer: CustomerState;
  protection: Protection;
  context: ShopContext;
  dictionary: TranslationDictionary;
  lang: string;
  merchant: string;
  /** On a page of its own, which closes once the order is sent; there the button stays at the bottom */
  onSent?: () => void;
}

/** Whose purse it is: chosen from several characters, else named */
export function Trader({ customer, context, dictionary, lang }: Pick<ShopCartProps, 'customer' | 'context' | 'dictionary' | 'lang'>) {
  const t = dictionary.shops;
  const { characterId, choices, holdings } = customer;
  const nameOf = (id: string) => context.characters.find((entry) => entry.id === id)?.name ?? t.unknown;
  const purse = holdings && (
    <span className="realm-shop-purse">
      <Icon name="coins" />
      <span className="sr-only">{t.purse}</span>
      {Object.keys(holdings.coins).length > 0 ? formatPurse(holdings.coins, context.book, dictionary.currencies, lang) : t.nothing}
    </span>
  );
  if (choices.length > 1) {
    return (
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <SelectField label={t.character} value={characterId} onChange={customer.setCharacterId} options={choices.map((id) => ({ value: id, label: nameOf(id) }))} className="min-w-40 flex-1" />
        {purse && <span className="pb-3">{purse}</span>}
      </div>
    );
  }
  return (
    <p className="flex flex-wrap items-baseline justify-between gap-x-4 text-sm">
      <span>
        {t.character} <strong>{nameOf(characterId)}</strong>
      </span>
      {purse}
    </p>
  );
}

interface Line {
  key: string;
  picture: React.ReactNode;
  name: string;
  detail: string;
  end: React.ReactNode;
  /** Under the line, before it changes */
  question?: React.ReactNode;
}

interface Haggled {
  key: string;
  name: string;
  /** Per piece, before and after the roll */
  before: number;
  now: number;
}

export default function ShopCart({ shop, customer, protection, context, dictionary, lang, merchant, onSent }: ShopCartProps) {
  const t = dictionary.shops;
  const { payload } = shop;
  const { cart, priced, who, held, payment, holdings } = customer;
  if (customer.empty || !priced) return <p className="text-sm text-fg-secondary">{t.cartEmpty}</p>;

  const price = (copper: number) => priceLabel(copper, context, dictionary, lang);
  const nameOf = (ref: string, name?: string) => name ?? context.itemLabel(ref);
  const fallback = defaultStage(context.stages);
  const stageText = (id: string | undefined) => stageLabel(context, dictionary, id) ?? stageLabel(context, dictionary, fallback?.id) ?? '';
  const stepper = (name: string, count: number, max: number, onChange: (count: number) => void) => (
    <NumberStepper
      value={count}
      min={1}
      max={Math.max(max, count)}
      onChange={onChange}
      label={formatMessage(t.pieces, { item: name })}
      decreaseLabel={t.remove}
      increaseLabel={t.addOne}
      remove={{ label: formatMessage(t.takeOut, { item: name }), onRemove: () => onChange(0) }}
      className="realm-shop-stepper"
    />
  );

  const paper = customer.paper;
  const lines: Line[] = [
    ...priced.bought.map((line): Line => {
      const stock = payload.stock.find((entry) => entry.id === line.stockId);
      const name = nameOf(line.ref, stock?.name);
      const id = line.stockId ?? '';
      return { key: `buy:${id}`, picture: <ItemPicture look={context.lookOf(line.ref, stock?.category)} />, name, detail: price(line.price), end: stepper(name, line.quantity, stock?.quantity ?? 999, (count) => customer.buy(id, count)) };
    }),
    ...(paper
      ? priced.papers.map((line): Line => {
          const name = paperName(paper.look, dictionary);
          return {
            key: `paper:${line.id}`,
            picture: <ItemPicture look={{ image: null, icon: 'scroll-text' }} />,
            name,
            detail: price(line.price),
            end: <Button variant="ghost" icon="trash" tone="danger-hover" aria-label={formatMessage(t.takeOut, { item: name })} onClick={() => customer.choosePaper(null)} />,
          };
        })
      : []),
    ...priced.sold.map((line): Line => {
      const name = nameOf(line.ref);
      const mended = cart.repair[heldKey(line.ref, line.condition)]?.quantity ?? 0;
      return {
        key: `sell:${heldKey(line.ref, line.condition)}`,
        picture: <ItemPicture look={context.lookOf(line.ref)} />,
        name: formatMessage(t.cartSell, { item: name }),
        detail: formatMessage(t.youGet, { amount: line.price === 0 ? t.nothing : price(line.price) }),
        end: stepper(name, line.quantity, held(line.ref, line.condition) - mended, (quantity) => protection.sell({ ref: line.ref, ...(line.condition ? { condition: line.condition } : {}), quantity }, 'cart')),
        question: protection.question(line, 'cart'),
      };
    }),
    ...priced.repaired.map((line): Line => {
      const name = nameOf(line.ref);
      const sold = cart.sell[heldKey(line.ref, line.from)]?.quantity ?? 0;
      return {
        key: `repair:${heldKey(line.ref, line.from)}`,
        picture: <ItemPicture look={context.lookOf(line.ref)} />,
        name: formatMessage(t.cartRepair, { item: name }),
        detail: formatMessage(t.cartRepairDetail, { from: stageText(line.from), to: stageText(line.target), price: price(line.price) }),
        end: stepper(name, line.quantity, held(line.ref, line.from) - sold, (quantity) => customer.repair({ ref: line.ref, ...(line.from ? { condition: line.from } : {}), target: line.target, quantity })),
      };
    }),
  ];

  const haggled: Haggled[] = payload.haggle.enabled
    ? [
        ...priced.bought.map((line) => {
          const stock = payload.stock.find((entry) => entry.id === line.stockId);
          return { key: haggleKey('buy', line.stockId ?? ''), name: nameOf(line.ref, stock?.name), before: (stock && buyPrice(payload, stock, context.infoOf(stock.ref), who, context.stages)) ?? line.price, now: line.price };
        }),
        ...(paper ? priced.papers.map((line) => ({ key: paperHaggleKey(line.id), name: paperName(paper.look, dictionary), before: paperPrice(payload, paper, who), now: line.price })) : []),
        ...priced.sold.map((line) => ({
          key: haggleKey('sell', line.ref, line.condition),
          name: nameOf(line.ref),
          before: sellPrice(payload, line.ref, line.condition, context.infoOf(line.ref), who, context.stages) ?? line.price,
          now: line.price,
        })),
      ]
    : [];
  const outcome = ({ key, name, before, now }: Haggled) => {
    const total = cart.haggle[key];
    if (total === undefined) return null;
    const shift = shiftOf(shop, total);
    const prices = { item: name, price: price(now), before: price(before), percent: Math.abs(shift) };
    const text = formatMessage({ stays: t.haggleStays, same: t.haggleSame, better: t.haggleBetter, worse: t.haggleWorse }[haggleOutcome(shift, before, now)], prices);
    if (shift === 0) return { icon: 'minus' as const, title: formatMessage(t.haggleEven, { merchant }), text };
    return shift < 0
      ? { icon: 'check' as const, title: formatMessage(t.haggleWon, { merchant }), text }
      : { icon: 'close' as const, title: formatMessage(t.haggleLost, { merchant }), text };
  };

  const currency = currencyOf(context.book, STANDARD_CURRENCY);
  const missing = holdings && payment === null && currency ? priced.total - purseValue(holdings.coins, currency) : 0;
  const after = customer.after;
  const isBargain = Object.keys(cart.haggle).some((key) => haggled.some((entry) => entry.key === key));
  const pay = (
    <Button
      variant="primary"
      className="w-full"
      busy={customer.busy}
      disabled={!shopUsable(shop) || payment === null || priced.problems.length > 0 || customer.here !== null || customer.overdrawn}
      onClick={() => void customer.send().then((sent) => sent && onSent?.())}
    >
      {t.pay}
    </Button>
  );

  return (
    <div className="space-y-5" {...OCCUPIED}>
      <ul className="realm-surface realm-list-rule realm-picture-rows hyphens-auto">
        {lines.map((line) => (
          <Fragment key={line.key}>
            <PictureRow picture={line.picture} name={line.name} detail={line.detail} end={line.end} />
            {line.question && <li>{line.question}</li>}
          </Fragment>
        ))}
      </ul>

      {haggled.length > 0 && (
        <section className="space-y-2">
          <h3 className="realm-section-title !items-center">
            {t.haggle}
            <Tag variant="gold">{dictionary.ui.houseRule}</Tag>
          </h3>
          <ul className="space-y-2">
            {haggled.map((entry) => {
              const result = outcome(entry);
              return (
                <li key={entry.key}>
                  {result ? (
                    <Alert icon={result.icon} title={result.title}>
                      {result.text}
                    </Alert>
                  ) : (
                    <div className="realm-surface flex items-center gap-3 px-3 py-2">
                      <Icon name="handshake" className="shrink-0 text-xl text-fg-secondary" />
                      <span className="min-w-0 flex-1">
                        <span className="block break-words text-sm text-fg">{entry.name}</span>
                        <span className="block text-2xs text-fg-secondary">{customer.tried.includes(entry.key) ? t.haggleTried : t.haggleRule}</span>
                      </span>
                      {!customer.tried.includes(entry.key) && (
                        <Button variant="ghost" size="sm" icon="dices" aria-label={formatMessage(t.haggleLabel, { item: entry.name })} disabled={!customer.canRoll} onClick={() => customer.roll(entry.key, entry.name)}>
                          {t.haggleRoll}
                        </Button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className="space-y-3" aria-label={t.sum}>
        <p className="flex flex-wrap items-baseline justify-between gap-x-4">
          <span>{priced.total === 0 ? t.even : priced.total > 0 ? t.youPay : t.youReceive}</span>
          {priced.total !== 0 && <strong className="realm-shop-sum">{price(Math.abs(priced.total))}</strong>}
        </p>
        {after && holdings && priced.total !== 0 && (
          <>
            <div className="realm-shop-coins">
              <CoinStacks purse={after} before={holdings.coins} book={context.book} labels={dictionary.currencies} lang={lang} noTotal />
            </div>
            <p className="text-sm text-fg-secondary">{Object.keys(after).length > 0 ? formatMessage(t.afterwards, { amount: formatPurse(after, context.book, dictionary.currencies, lang) }) : t.afterwardsNothing}</p>
          </>
        )}
        {priced.problems.length > 0 && <Alert tone="warning">{priced.problems.map((problem) => t.reasons[problem]).join(' ')}</Alert>}
        {holdings && payment === null && <Alert tone="warning" title={t.cantAfford}>{missing > 0 && formatMessage(t.missingCoins, { amount: price(missing) })}</Alert>}
        {customer.overdrawn && <Alert tone="warning">{t.notEnoughItems}</Alert>}
        {!onSent && pay}
        <p className="text-center text-2xs text-fg-secondary">{customer.here ? t.payAfter : isBargain ? t.payHaggled : t.payHint}</p>
      </section>
      {onSent && <div className="realm-shop-bar">{pay}</div>}
    </div>
  );
}

