/**
 * The shops as players see them (phase H; redesign): the list, the open shop
 * and the cart, beside each other as far as there is room, otherwise one
 * after the other.
 */
import type { ReactNode } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import SearchField from '../base/SearchField';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/items';
import '../../i18n/parts/shops';
import type { Identity } from '../../lib/crypto/identity';
import { playersUnread } from '../../lib/campaign/playersUnread';
import type { QuestProtection } from '../../lib/quests/questMarks';
import type { CharacterRecord } from '../../lib/characters/wire';
import type { ContentSource } from '../../lib/rules/srd521/content';
import type { OpenShop } from '../../lib/shops';
import type { WorldGraph } from '../../lib/world';
import { formatMessage } from '../../lib/ui/format';
import ShopCart, { Trader, styles } from './ShopCart';
import ShopGoods from './ShopGoods';
import ShopHead from './ShopHead';
import ShopList from './ShopList';
import { merchantName, priceLabel, type ShopContext, type ShopRoom } from './context';
import { useCustomer, type WaitingOrder } from './useCustomer';
import { useProtection } from './useProtection';
import '../../styles/campaign.css';
import '../../styles/shops.css';

export { styles };

export interface ShopViewProps {
  shops: readonly OpenShop[];
  /** The open one */
  shop: OpenShop | null;
  room: ShopRoom;
  graph: WorldGraph | null;
  context: ShopContext;
  dictionary: TranslationDictionary;
  lang: string;
  campaignId: string;
  identity: Identity;
  /** What is searched for among the shops */
  query: string;
  onQuery: (query: string) => void;
  /** What is searched for among the goods of the open shop */
  ware: string;
  onWare: (ware: string) => void;
  onOpen: (id: string | null) => void;
  /** Its title with what belongs to it, its kind, place and merchant */
  title: ReactNode;
  line: ReactNode;
  onRead: (paperId: string) => void;
  /** The paper that is being fetched to read */
  reading: string | null;
}

interface PlayerShopsProps extends ShopViewProps {
  /** What quests need; null where the campaign has none */
  loadProtection: (() => Promise<QuestProtection>) | null;
  userId: string;
  ownRecords: CharacterRecord[];
  sources: ContentSource[];
  hasDocuments: boolean;
  /** Without room beside the goods the cart is a page of its own */
  cartOpen: boolean;
  onCart: (open: boolean) => void;
}

/** So many goods are at a glance; more are searched */
const SEARCH_FROM = 6;

export function WareSearch({ ware, onWare, dictionary, className }: { ware: string; onWare: (ware: string) => void; dictionary: TranslationDictionary; className?: string }) {
  const t = dictionary.shops;
  return <SearchField value={ware} onChange={onWare} placeholder={t.searchWare} label={t.searchWareLabel} clearLabel={t.clearSearch} hideLabel className={className} />;
}

export const hasWareSearch = (shop: OpenShop) => shop.payload.stock.length >= SEARCH_FROM;

export default function PlayerShops(props: PlayerShopsProps) {
  const { shops, shop, room, graph, context, dictionary, lang, ownRecords } = props;
  const t = dictionary.shops;
  const customer = useCustomer({ shop, t, dictionary, userId: props.userId, campaignId: props.campaignId, identity: props.identity, context, ownRecords, sources: props.sources, hasDocuments: props.hasDocuments });
  const protection = useProtection({ customer, load: props.loadProtection, shopId: shop?.id ?? '', nameOf: context.itemLabel, dictionary });
  const nameOf = (id: string) => context.characters.find((entry) => entry.id === id)?.name ?? t.unknown;
  const several = ownRecords.length > 1;

  const note = (order: WaitingOrder) => {
    const name = shops.find((entry) => entry.id === order.shopId)?.payload.name;
    if (!name) return null;
    return (
      <Alert
        key={`${order.shopId}:${order.characterId}`}
        icon="hourglass"
        title={formatMessage(several ? t.waitingOrderOf : t.waitingOrder, { shop: name, name: nameOf(order.characterId) })}
        action={
          <Button variant="ghost" size="sm" busy={customer.busy} onClick={() => void customer.withdraw(order)}>
            {t.withdraw}
          </Button>
        }
      >
        {order.haggled ? t.requestHaggled : t.requestOpen}
      </Alert>
    );
  };

  /** What became of the last order here: it waits, or was declined */
  const { here, refused } = customer;
  const lastOrder = here
    ? note(here)
    : refused && (
        <Alert tone="warning" title={formatMessage(several ? t.refusedOf : t.refused, { name: nameOf(refused.characterId) })}>
          {refused.price ? t.refusedPrice : t.refusedHint}
        </Alert>
      );

  const list = (
    <ShopList shops={shops} graph={graph} dictionary={dictionary} isDm={false} narrow={room === 'three' && shop !== null} current={shop?.id ?? null} waiting={new Set(customer.waiting.map((order) => order.shopId))} query={props.query} onQuery={props.onQuery} onOpen={props.onOpen}>
      {!shop && customer.waiting.length > 0 && (
        <section className="space-y-2 pt-3">
          <h2 className="realm-section-title">{t.waits}</h2>
          {customer.waiting.map(note)}
        </section>
      )}
    </ShopList>
  );
  if (!shop) return <div className="max-w-3xl">{list}</div>;

  const { payload } = shop;
  const merchant = merchantName(shop, graph) || t.theMerchant;
  const isBeside = room !== 'one';
  const total = customer.priced?.total ?? 0;
  const price = (copper: number) => priceLabel(copper, context, dictionary, lang);

  if (!isBeside && props.cartOpen && customer.trading) {
    return (
      <div className="space-y-6">
        <ShopHead title={t.cart} line={formatMessage(t.cartFor, { shop: payload.name, name: nameOf(customer.characterId) })} back={{ label: payload.name, onBack: () => props.onCart(false) }} />
        {lastOrder}
        <ShopCart shop={shop} customer={customer} protection={protection} context={context} dictionary={dictionary} lang={lang} merchant={merchant} onSent={() => props.onCart(false)} />
      </div>
    );
  }

  const description = payload.description && <p className="whitespace-pre-line font-serif text-lg leading-relaxed text-fg">{payload.description}</p>;
  const hints = (
    <>
      {!payload.open && (
        <Alert icon="store" title={t.closedTitle}>
          {t.closedHint}
        </Alert>
      )}
      {payload.open && ownRecords.length === 0 && <Alert>{playersUnread() ?? t.noCharacter}</Alert>}
    </>
  );
  const search = hasWareSearch(shop) && <WareSearch ware={props.ware} onWare={props.onWare} dictionary={dictionary} className={isBeside ? 'w-64' : undefined} />;
  const goods = <ShopGoods key={shop.id} shop={shop} customer={customer} context={context} dictionary={dictionary} lang={lang} query={props.ware} merchant={merchant} search={isBeside ? undefined : search} onRead={props.onRead} protection={protection} reading={props.reading} />;
  return (
    <div className="space-y-6">
      <ShopHead title={props.title} line={props.line} back={room === 'three' ? undefined : { label: t.title, onBack: () => props.onOpen(null) }}>
        {isBeside && search}
      </ShopHead>
      {isBeside ? (
        <div className="realm-shop-columns" data-room={room}>
          {room === 'three' && list}
          <div className="min-w-0 space-y-6">
            {goods}
            {description}
          </div>
          <aside className="min-w-0 space-y-4" aria-label={t.cart}>
            {hints}
            {customer.trading && (
              <>
                <h2 className="realm-section-title !mb-0">{t.cart}</h2>
                <Trader customer={customer} context={context} dictionary={dictionary} lang={lang} />
                {lastOrder}
                <ShopCart shop={shop} customer={customer} protection={protection} context={context} dictionary={dictionary} lang={lang} merchant={merchant} />
              </>
            )}
          </aside>
        </div>
      ) : (
        <div className="space-y-5">
          {description}
          {hints}
          {customer.trading && <Trader customer={customer} context={context} dictionary={dictionary} lang={lang} />}
          {lastOrder}
          {goods}
          {customer.trading && !customer.empty && (
            <div className="realm-shop-bar">
              <Button variant="primary" onClick={() => props.onCart(true)}>
                {formatMessage(total < 0 ? t.toCartGet : t.toCart, { amount: price(Math.abs(total)) })}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
