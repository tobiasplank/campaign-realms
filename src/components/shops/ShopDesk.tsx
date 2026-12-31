/**
 * A shop as DM roles see it (phase H; redesign): orders that wait for them,
 * the stock, papers, the merchant's cash and the last deals.
 */
import { useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import { later } from '../base/Later';
import ModuleNew from '../base/ModuleNew';
import PictureRow from '../base/PictureRow';
import { useCharacterPortraits } from '../encounters/useCharacterPortraits';
import '../../i18n/parts/base';
import '../../i18n/parts/items';
import '../../i18n/parts/shops';
import '../../i18n/parts/wearers';
import { nameStateOf } from '../../lib/campaign/nameState';
import type { CampaignCharacterRecord } from '../../lib/characters/wire';
import { buyPrice, paperPrice, type Customer } from '../../lib/shops/order';
import { baseStockKey } from '../../lib/shops/shop';
import { formatMessage } from '../../lib/ui/format';
import ItemPicture from './ItemPicture';
import { WareSearch, hasWareSearch, type ShopViewProps } from './PlayerShops';
import ShopDeals from './ShopDeals';
import ShopHead from './ShopHead';
import HeaderPart from '../campaign/workspace/HeaderPart';
import ShopList from './ShopList';
import ShopOrders from './ShopOrders';
import { matches, priceLabel, stageLabel } from './context';
import '../../styles/campaign.css';
import '../../styles/shops.css';

const ShopShelf = later(() => import('./ShopShelf'), { spinner: true });

interface ShopDeskProps extends ShopViewProps {
  records: CampaignCharacterRecord[];
  /** Titles of documents by id */
  titles: ReadonlyMap<string, string>;
  hasDocuments: boolean;
  busy: boolean;
  onEdit: () => void;
  onMore: () => void;
  onRestock: () => void;
  onNew: () => void;
  onChanged: () => Promise<void>;
}

/** Goods shown at first */
const SHOWN = 5;
/** The price nobody in particular pays */
const ANYONE: Customer = { characterId: '', partyIds: [] };
const NOBODY = new Set<string>();

export default function ShopDesk(props: ShopDeskProps) {
  const { shops, shop, room, graph, context, dictionary, lang, busy } = props;
  const t = dictionary.shops;
  const portraits = useCharacterPortraits(props.records, context.keys);
  const [all, setAll] = useState<string | null>(null);
  const isNamed = (id: string) => context.characters.some((character) => character.id === id);
  const characterName = (id: string) => context.characters.find((character) => character.id === id)?.name ?? t.unknown;

  const list = (
    <ShopList shops={shops} graph={graph} dictionary={dictionary} isDm narrow={room === 'three' && shop !== null} current={shop?.id ?? null} waiting={NOBODY} query={props.query} onQuery={props.onQuery} onOpen={props.onOpen}>
      {shop ? (
        <Button variant="ghost" icon="plus" onClick={props.onNew}>
          {t.create}
        </Button>
      ) : (
        <p className="text-sm text-fg-secondary">{t.automatHint}</p>
      )}
    </ShopList>
  );
  if (!shop) {
    const create = (
      <Button variant="primary" className="w-full" onClick={props.onNew}>
        {t.create}
      </Button>
    );
    return (
      <div className="max-w-3xl">
        <HeaderPart place="actions">
          <div className="max-lg:hidden">{create}</div>
        </HeaderPart>
        {list}
        <ModuleNew>{create}</ModuleNew>
      </div>
    );
  }

  const { payload } = shop;
  const secret = shop.secret?.payload ?? null;
  const price = (copper: number) => priceLabel(copper, context, dictionary, lang);
  const titleOf = (paperId: string) => props.titles.get(secret?.papers?.[paperId] ?? '');
  const base = new Map((secret?.baseStock ?? []).map((line) => [baseStockKey(line), line.quantity]));
  const nameOf = (line: (typeof payload.stock)[number]) => line.name ?? context.itemLabel(line.ref);
  const isAll = all === shop.id || props.ware.trim() !== '';
  const found = payload.stock.filter((line) => matches(props.ware, nameOf(line)));
  const papers = props.hasDocuments ? (payload.papers ?? []) : [];

  const search = <WareSearch ware={props.ware} onWare={props.onWare} dictionary={dictionary} className={room === 'one' ? 'mb-3' : 'w-64'} />;
  const orders = <ShopOrders key={shop.id} shop={shop} dictionary={dictionary} lang={lang} context={context} campaignId={props.campaignId} identity={props.identity} characterName={characterName} portraits={portraits} titleOf={titleOf} nameState={(id) => nameStateOf(id, context.namesUnread ? null : { has: isNamed }, props.records)} onChanged={props.onChanged} />;
  const stock = (
    <section aria-labelledby="shop-stock">
      <h2 id="shop-stock" className="realm-section-title !items-center">
        {t.stock}
        {base.size > 0 && (
          <Button variant="ghost" size="sm" icon="rotate-ccw" title={t.restockHint} onClick={props.onRestock} disabled={busy}>
            {t.restock}
          </Button>
        )}
      </h2>
      {room === 'one' && isAll && hasWareSearch(shop) && search}
      {payload.stock.length === 0 ? (
        <p className="text-sm text-fg-secondary">{t.stockEmpty}</p>
      ) : found.length === 0 ? (
        <p className="text-sm text-fg-secondary">{t.noGoods}</p>
      ) : (
        <ul className="realm-surface realm-list-rule realm-picture-rows">
          {(isAll ? found : found.slice(0, SHOWN)).map((line) => {
            const unit = buyPrice(payload, line, context.infoOf(line.ref), ANYONE, context.stages);
            const goal = base.get(baseStockKey(line));
            const amount = line.quantity === null ? t.unlimited : goal ? formatMessage(t.ofBase, { count: line.quantity, base: goal }) : line.quantity === 0 ? t.soldOut : formatMessage(t.inStock, { count: line.quantity });
            const wearers = context.wearersOf(line.ref);
            return (
              <PictureRow
                key={line.id}
                picture={<ItemPicture look={context.lookOf(line.ref, line.category)} />}
                name={nameOf(line)}
                detail={
                  <>
                    {[stageLabel(context, dictionary, line.condition), amount].filter(Boolean).join(', ')}
                    {wearers && <span className="block">{`${dictionary.wearers.fact}: ${wearers}`}</span>}
                  </>
                }
                end={<span className={unit === null ? 'text-2xs text-fg-secondary' : 'realm-shop-price shrink-0'}>{unit === null ? t.notForSale : price(unit)}</span>}
              />
            );
          })}
        </ul>
      )}
      <div className="mt-1 flex flex-wrap items-center justify-between gap-x-4">
        <Button variant="ghost" size="sm" icon="pencil" className="-ml-2" onClick={props.onEdit} disabled={busy}>
          {t.edit}
        </Button>
        {payload.stock.length > SHOWN && !props.ware.trim() && (
          <Button variant="ghost" size="sm" className="-mr-2" aria-expanded={isAll} onClick={() => setAll(isAll ? null : shop.id)}>
            {isAll ? t.showLess : formatMessage(t.allGoods, { count: payload.stock.length })}
          </Button>
        )}
      </div>
    </section>
  );
  const shelf = papers.length > 0 && (
    <section aria-labelledby="shop-papers">
      <h2 id="shop-papers" className="realm-section-title">
        {t.papers.heading}
      </h2>
      <ShopShelf papers={papers} price={(paper) => price(paperPrice(payload, paper, ANYONE))} titleOf={titleOf} onRead={props.onRead} reading={props.reading} dictionary={dictionary} />
    </section>
  );
  const purse = secret && (
    <section aria-labelledby="shop-cash">
      <h2 id="shop-cash" className="realm-section-title">
        {t.cash}
        <span>{t.onlyDms}</span>
      </h2>
      <p className={secret.cash === null ? undefined : 'realm-shop-sum'}>{secret.cash === null ? t.cashUnlimited : secret.cash === 0 ? t.cashEmpty : price(secret.cash)}</p>
      {secret.notes && (
        <div className="mt-4">
          <h3 className="realm-field-label">{t.form.notes}</h3>
          <p className="whitespace-pre-line text-sm">{secret.notes}</p>
        </div>
      )}
    </section>
  );
  const deals = <ShopDeals titles={props.titles} shop={shop} dictionary={dictionary} lang={lang} context={context} campaignId={props.campaignId} identity={props.identity} characterName={characterName} isNamed={isNamed} onChanged={props.onChanged} />;
  const description = payload.description && <p className="whitespace-pre-line font-serif text-lg leading-relaxed text-fg">{payload.description}</p>;

  return (
    <div className="space-y-6">
      <ShopHead title={props.title} line={props.line} back={room === 'three' ? undefined : { label: t.title, onBack: () => props.onOpen(null) }}>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {room !== 'one' && hasWareSearch(shop) && search}
          <Button icon="more" onClick={props.onMore}>
            {t.moreButton}
          </Button>
        </div>
      </ShopHead>
      {!payload.open && (
        <Alert icon="store" title={t.closedTitle}>
          {t.closedHintDm}
        </Alert>
      )}
      {room === 'one' ? (
        <div className="space-y-8">
          {orders}
          {stock}
          {shelf}
          {purse}
          {deals}
          {description}
        </div>
      ) : (
        <div className="realm-shop-columns" data-room={room}>
          {room === 'three' && list}
          <div className="min-w-0 space-y-8">
            {orders}
            {stock}
            {shelf}
            {description}
          </div>
          <div className="min-w-0 space-y-8">
            {purse}
            {deals}
          </div>
        </div>
      )}
    </div>
  );
}
