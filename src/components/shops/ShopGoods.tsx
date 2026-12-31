/**
 * What a customer finds in a shop (redesign): goods to buy, what the merchant
 * takes, repairs and papers, a tab each. Everything goes into the cart beside
 * it (ShopCart.tsx).
 */
import { Fragment, useEffect, useId, useRef, useState } from 'react';
import Button from '../base/Button';
import { useConfirmation } from '../base/ConfirmBar';
import ChoiceRows from '../base/ChoiceRows';
import { later } from '../base/Later';
import PictureRow from '../base/PictureRow';
import Tabs, { tabPanelProps } from '../base/Tabs';
import Tag from '../base/Tag';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/questMarks';
import '../../i18n/parts/shops';
import '../../i18n/parts/wearers';
import { defaultStage } from '../../lib/items/conditions';
import type { OpenShop } from '../../lib/shops';
import { buyPrice, paperPrice, repairDcFor, repairPrice, repairTargets, sellPrice } from '../../lib/shops/order';
import { shopServices } from '../../lib/shops/shop';
import { contentKey } from '../../lib/srd/content';
import { formatMessage } from '../../lib/ui/format';
import ItemPicture from './ItemPicture';
import { matches, priceLabel, stageLabel, type ShopContext } from './context';
import { heldKey, type CustomerState } from './useCustomer';
import '../../styles/shops.css';

// Few shops sell papers
const ShopShelf = later(() => import('./ShopShelf'), { spinner: true });

export type QuestMarks = Awaited<ReturnType<typeof import('../../lib/quests/questMarks').loadQuestMarks>>;

const NO_MARKS: QuestMarks = new Map();

interface ShopGoodsProps {
  shop: OpenShop;
  customer: CustomerState;
  context: ShopContext;
  dictionary: TranslationDictionary;
  lang: string;
  /** What is searched for among the goods */
  query: string;
  /** The merchant in a sentence */
  merchant: string;
  /** Between the tabs and the goods, where the head has no room for it */
  search?: React.ReactNode;
  onRead: (paperId: string) => void;
  /** Which items belong to a quest, by item; null where the campaign has no quests */
  loadMarks: (() => Promise<QuestMarks>) | null;
  /** The paper that is being fetched to read */
  reading: string | null;
}

type GoodsTab = 'buy' | 'sell' | 'repair' | 'papers';

export default function ShopGoods({ shop, customer, context, dictionary, lang, query, merchant, search, onRead, loadMarks, reading }: ShopGoodsProps) {
  const t = dictionary.shops;
  const { payload } = shop;
  const { trading, cart, who, handedOver } = customer;
  const prefix = useId();
  const [chosenTab, setTab] = useState<GoodsTab>('buy');
  const [picked, setPicked] = useState<string | null>(null);
  const [targets, setTargets] = useState<Record<string, string>>({});
  const price = (copper: number) => priceLabel(copper, context, dictionary, lang);
  const nameOf = (ref: string, name?: string) => name ?? context.itemLabel(ref);
  const smith = payload.smith;
  const repairs = trading && smith && context.stages.length > 0 && shopServices(payload).repairs.length > 0;
  const tabs = [
    { id: 'buy' as const, label: t.tabs.buy },
    ...(trading ? [{ id: 'sell' as const, label: t.tabs.sell }] : []),
    ...(repairs ? [{ id: 'repair' as const, label: t.tabs.repair }] : []),
    ...(customer.papers.length > 0 ? [{ id: 'papers' as const, label: t.tabs.papers }] : []),
  ];
  const tab = tabs.some((entry) => entry.id === chosenTab) ? chosenTab : 'buy';
  // What belongs to a quest is asked about once before its first piece goes into the cart
  const [marks, setMarks] = useState<QuestMarks | null>(loadMarks ? null : NO_MARKS);
  const agreed = useRef(new Set<string>());
  const confirmation = useConfirmation(dictionary.shops.form.cancel);
  useEffect(() => {
    if (tab !== 'sell' || !loadMarks) return;
    let active = true;
    loadMarks().then(
      (loaded) => active && setMarks(loaded),
      (err: unknown) => {
        console.error('[shops] Loading the items of quests failed:', err);
        if (active) setMarks(NO_MARKS);
      },
    );
    return () => {
      active = false;
    };
  }, [tab, loadMarks]);
  const fallback = defaultStage(context.stages);
  const stageText = (id: string | undefined) => stageLabel(context, dictionary, id) ?? stageLabel(context, dictionary, fallback?.id) ?? '';
  const inCart = (count: number) => (count > 0 ? formatMessage(t.inCart, { count }) : null);
  const facts = (...parts: (string | null | false | undefined)[]) => parts.filter(Boolean).join(', ');
  const owned = (stage: string | null | undefined, count: number) => (stage ? formatMessage(t.youHaveOf, { stage, count }) : formatMessage(t.youHave, { count }));

  const add = (label: string, isFull: boolean, onAdd: () => void) => (
    <Button variant="ghost" size="sm" icon="plus" className="-my-1 -mr-2" aria-label={`${t.addToCart}: ${label}`} disabled={isFull} onClick={onAdd}>
      {t.addToCart}
    </Button>
  );
  const end = (amount: string | null, action: React.ReactNode) => (
    <span className="realm-shop-end">
      {amount !== null && <span className="realm-shop-price">{amount}</span>}
      {action}
    </span>
  );

  const goods = () => {
    const lines = payload.stock.filter((line) => matches(query, nameOf(line.ref, line.name)));
    if (payload.stock.length === 0) return <p className="text-sm text-fg-secondary">{t.stockEmpty}</p>;
    if (lines.length === 0) return <p className="text-sm text-fg-secondary">{t.noGoods}</p>;
    return (
      <ul className="realm-surface realm-list-rule realm-picture-rows">
        {lines.map((line) => {
          const unit = buyPrice(payload, line, context.infoOf(line.ref), who, context.stages);
          const count = cart.buy[line.id] ?? 0;
          const name = nameOf(line.ref, line.name);
          const wearers = context.wearersOf(line.ref);
          const soldOut = line.quantity === 0;
          return (
            <PictureRow
              key={line.id}
              picture={<ItemPicture look={context.lookOf(line.ref, line.category)} />}
              name={name}
              detail={
                <>
                  {facts(stageLabel(context, dictionary, line.condition), line.quantity === null ? t.unlimited : soldOut ? t.soldOut : formatMessage(t.inStock, { count: line.quantity }), inCart(count))}
                  {wearers && <span className="block">{`${dictionary.wearers.fact}: ${wearers}`}</span>}
                </>
              }
              end={end(
                unit === null ? null : price(unit),
                unit === null ? (
                  <span className="text-2xs text-fg-secondary">{t.notForSale}</span>
                ) : (
                  trading && (soldOut ? <span className="text-2xs text-fg-secondary">{t.notNow}</span> : add(name, line.quantity !== null && line.quantity <= count, () => customer.buy(line.id, count + 1)))
                ),
              )}
            />
          );
        })}
      </ul>
    );
  };

  const selling = () => {
    const buys = payload.buyback > 0 ? shopServices(payload).buys : [];
    if (buys.length === 0) return <p className="text-sm text-fg-secondary">{formatMessage(t.notBuying, { merchant })}</p>;
    const sellable = (customer.holdings?.items ?? []).flatMap((item) => {
      if (!('ref' in item)) return [];
      const unit = sellPrice(payload, item.ref, item.condition, context.infoOf(item.ref), who, context.stages);
      return unit === null ? [] : [{ ...item, unit }];
    });
    const shown = sellable.filter((item) => matches(query, nameOf(item.ref)));
    return (
      <div className="space-y-3">
        {payload.services && <p className="text-sm text-fg-secondary">{formatMessage(t.buys, { merchant, list: new Intl.ListFormat(lang, { type: 'conjunction' }).format(buys.map((category) => t.services[category])) })}</p>}
        {!customer.holdings || !marks ? null : sellable.length === 0 ? (
          <p className="text-sm text-fg-secondary">{t.sellEmpty}</p>
        ) : shown.length === 0 ? (
          <p className="text-sm text-fg-secondary">{t.noGoods}</p>
        ) : (
          <ul className="realm-surface realm-list-rule realm-picture-rows">
            {shown.map((item) => {
              const key = heldKey(item.ref, item.condition);
              const count = cart.sell[key]?.quantity ?? 0;
              const name = nameOf(item.ref);
              const belongs = marks.get(contentKey(item.ref)) ?? [];
              const warning = belongs.find(({ keep }) => keep);
              const sell = () => customer.sell({ ref: item.ref, ...(item.condition ? { condition: item.condition } : {}), quantity: count + 1 });
              const asked = `${customer.characterId} ${key}`;
              const offer = () => {
                if (!warning || count > 0 || agreed.current.has(asked)) return sell();
                confirmation.ask({
                  key: asked,
                  tone: 'warning',
                  text: formatMessage(dictionary.questMarks.sellAsk, { item: name, quest: warning.title }),
                  label: dictionary.questMarks.sellAnyway,
                  run: async () => {
                    agreed.current.add(asked);
                    sell();
                  },
                });
              };
              const question = confirmation.bar(asked);
              return (
                <Fragment key={key}>
                  <PictureRow
                    picture={<ItemPicture look={context.lookOf(item.ref)} />}
                    name={name}
                    detail={
                      <>
                        {facts(owned(stageLabel(context, dictionary, item.condition), item.quantity), inCart(count))}
                        {belongs.length > 0 && <span className="block">{formatMessage(dictionary.questMarks.belongs, { quest: belongs[0].title })}</span>}
                      </>
                    }
                    end={end(
                      item.unit === 0 ? t.nothing : price(item.unit),
                      add(name, handedOver(item.ref, item.condition) >= item.quantity, offer),
                    )}
                  />
                  {question && <li>{question}</li>}
                </Fragment>
              );
            })}
          </ul>
        )}
      </div>
    );
  };

  const repairing = () => {
    if (!smith) return null;
    const repairable = (customer.holdings?.items ?? []).flatMap((item) => {
      if (!('ref' in item)) return [];
      const goals = repairTargets(payload, context.infoOf(item.ref), context.stages, item.condition);
      return goals.length === 0 ? [] : [{ ref: item.ref, condition: item.condition, quantity: item.quantity, goals }];
    });
    const shown = repairable.filter((item) => matches(query, nameOf(item.ref)));
    const open = shown.find((item) => heldKey(item.ref, item.condition) === picked) ?? shown[0];
    return (
      <div className="space-y-4">
        <p className="text-sm text-fg-secondary">
          {formatMessage(t.repairModes[smith.mode], { merchant, bonus: smith.bonus })} {formatMessage(t.repairBest, { stage: stageText(smith.best) })} <Tag variant="gold">{dictionary.ui.houseRule}</Tag>
        </p>
        {!customer.holdings ? null : repairable.length === 0 ? (
          <p className="text-sm text-fg-secondary">{t.repairEmpty}</p>
        ) : shown.length === 0 ? (
          <p className="text-sm text-fg-secondary">{t.noGoods}</p>
        ) : (
          shown.map((item) => {
            const key = heldKey(item.ref, item.condition);
            const name = nameOf(item.ref);
            const count = cart.repair[key]?.quantity ?? 0;
            const row = (
              <ul className="realm-surface realm-picture-rows">
                <PictureRow
                  picture={<ItemPicture look={context.lookOf(item.ref)} />}
                  name={name}
                  detail={facts(owned(stageText(item.condition), item.quantity), inCart(count))}
                  onOpen={item === open ? undefined : () => setPicked(key)}
                  end={item === open ? undefined : <span className="text-2xs font-bold text-accent" aria-hidden="true">{t.repairPick}</span>}
                />
              </ul>
            );
            if (item !== open) return <div key={key}>{row}</div>;
            const target = item.goals.find((stage) => stage.id === (targets[key] ?? cart.repair[key]?.target)) ?? item.goals[item.goals.length - 1];
            const costOf = (stage: string) => repairPrice(payload, item.ref, item.condition, stage, context.infoOf(item.ref), who, context.stages);
            const cost = costOf(target.id);
            return (
              <div key={key} className="space-y-3">
                {row}
                <ChoiceRows
                  label={t.repairTarget}
                  value={target.id}
                  onChange={(value) => {
                    setTargets((current) => ({ ...current, [key]: value }));
                    // What lies in the cart already follows the choice
                    if (count > 0) customer.repair({ ref: item.ref, ...(item.condition ? { condition: item.condition } : {}), target: value, quantity: count });
                  }}
                  options={item.goals.map((stage) => {
                    const amount = costOf(stage.id);
                    const text = amount === null ? t.notForSale : price(amount);
                    return { value: stage.id, label: stageText(stage.id), detail: smith.mode === 'rolled' ? formatMessage(t.repairAgainst, { price: text, dc: repairDcFor(context.stages, stage.id) }) : text, disabled: amount === null };
                  })}
                />
                <p className="text-sm text-fg-secondary">{t.repairHints[smith.mode]}</p>
                <Button
                  icon="wrench"
                  disabled={cost === null || handedOver(item.ref, item.condition) >= item.quantity}
                  onClick={() => customer.repair({ ref: item.ref, ...(item.condition ? { condition: item.condition } : {}), target: target.id, quantity: count + 1 })}
                >
                  {cost === null ? t.notForSale : formatMessage(t.repairAdd, { price: price(cost) })}
                </Button>
              </div>
            );
          })
        )}
      </div>
    );
  };

  const content = () => {
    if (tab === 'sell') return selling();
    if (tab === 'repair') return repairing();
    if (tab === 'papers') return <ShopShelf papers={customer.papers} price={(paper) => price(paperPrice(payload, paper, who))} chosen={customer.paper?.id ?? null} onChoose={trading ? customer.choosePaper : null} onRead={onRead} reading={reading} dictionary={dictionary} />;
    return goods();
  };
  return (
    <div className="space-y-4">
      {tabs.length > 1 && (
        <Tabs
          tabs={tabs}
          value={tab}
          onChange={setTab}
          label={t.tabs.label}
          idPrefix={prefix}
          className="realm-tabs--fill"
        />
      )}
      <div className="space-y-4" {...(tabs.length > 1 ? tabPanelProps(prefix, tab, true) : {})}>
        {tab !== 'papers' && search}
        {content()}
      </div>
    </div>
  );
}
