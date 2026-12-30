/**
 * The customer side of a shop (phase H): stock with prices for the chosen
 * character, goods the merchant buys from it, a cart with haggling, and the
 * request an open DM browser books. One haggling check per item and visit
 * (kept for the browser tab, so reloading doesn't give another try).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import { later } from '../base/Later';
import SelectField from '../base/SelectField';
import Tag from '../base/Tag';
import { paperName } from '../character/trades/paperName';
import { useRoller } from '../play/useRoller';
import { formatPurse } from '../campaign/currency/labels';
import { priceLabel, stageLabel, type ShopContext, type ShopLabels } from './ShopsApp';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/items';
import '../../i18n/parts/wearers';
import type { Identity } from '../../lib/crypto/identity';
import type { CharacterRecord } from '../../lib/characters/wire';
import type { ContentSource } from '../../lib/rules/srd521/content';
import { copperToCoins } from '../../lib/campaign/inventory';
import { takeFromPurse, type Purse } from '../../lib/campaign/currency';
import { decideShopRequest, fetchInventory, holdingsOf, isAlreadyDecided, openInventory, type OpenedEntry } from '../../lib/campaign/inventoryStore';
import { partiesOf } from '../../lib/campaign/parties';
import { loadCharacterSheets, type DerivedSheet } from '../../lib/encounters/initiative';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { playersUnread } from '../../lib/campaign/playersUnread';
import { formatMessage } from '../../lib/ui/format';
import { OCCUPIED } from '../../lib/ui/occupied';
import { showToast } from '../../lib/ui/toast';
import { InventoryError } from '../../lib/campaign/inventoryStore';
import { buyPrice, haggleKey, haggleShift, lineTotal, paperHaggleKey, paperPrice, priceOrder, repairPrice, repairTargets, sellPrice, type Customer, type ShopOrder } from '../../lib/shops/order';
import { defaultStage } from '../../lib/items/conditions';
import { openRequestsOf, requestShopTrade, type OpenShop } from '../../lib/shops';
import { shopServices } from '../../lib/shops/shop';

interface ShopCartProps {
  shop: OpenShop;
  t: ShopLabels;
  dictionary: TranslationDictionary;
  lang: string;
  userId: string;
  campaignId: string;
  identity: Identity;
  context: ShopContext;
  ownRecords: CharacterRecord[];
  /** SRD content for deriving the sheets of own characters */
  sources: ContentSource[];
  isDm: boolean;
  /** Whether the campaign has documents, so papers can be sold */
  hasDocuments: boolean;
  /** DM roles: title of a paper on the shelf */
  titleOf: (paperId: string) => string | undefined;
  onRead: (paperId: string) => void;
  /** The paper that is being fetched to read */
  reading: string | null;
}

// Few shops sell papers
const ShopShelf = later(() => import('./ShopShelf'), { spinner: true });

interface CustomerState {
  holdings: ReturnType<typeof holdingsOf>;
  request: OpenedEntry | null;
}

const LIVE_TABLES = ['campaign_inventory_entries'] as const;
const sellKey = (ref: string, condition?: string) => `${ref}@${condition ?? ''}`;
const triedKey = (shopId: string, characterId: string) => `realm-haggle:${shopId}:${characterId}`;

function readTried(shopId: string, characterId: string): string[] {
  try {
    const value = JSON.parse(sessionStorage.getItem(triedKey(shopId, characterId)) ?? '{}') as unknown;
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? Object.keys(value) : [];
  } catch {
    return [];
  }
}

export default function ShopCart(props: ShopCartProps) {
  const { shop, t, dictionary, context } = props;
  const payload = shop.payload;
  const [characterId, setCharacterId] = useState<string>(props.ownRecords[0]?.id ?? '');
  const [sheets, setSheets] = useState<Map<string, DerivedSheet> | null>(null);
  const [customer, setCustomer] = useState<CustomerState | null>(null);
  const [run, setRun] = useState(0);
  const [buy, setBuy] = useState<Record<string, number>>({});
  const [sell, setSell] = useState<Record<string, { ref: string; condition?: string; quantity: number }>>({});
  const [haggle, setHaggle] = useState<Record<string, number>>({});
  // Repairs (Q3): the chosen target per held line, and the lines handed over
  const [repairPick, setRepairPick] = useState<Record<string, string>>({});
  const [repair, setRepair] = useState<Record<string, { ref: string; condition?: string; target: string; quantity: number }>>({});
  const [paper, setPaper] = useState<string | null>(null);
  const [tried, setTried] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const roller = useRoller(props.userId, 'shop', dictionary);
  const trading = !props.isDm && characterId !== '';

  useEffect(() => {
    if (props.ownRecords.length === 0) return;
    let active = true;
    loadCharacterSheets({ campaignId: props.campaignId, keys: context.keys, identity: props.identity, sources: props.sources, own: props.ownRecords, shared: [] })
      .then((loaded) => active && setSheets(loaded))
      .catch((err) => {
        console.error('[shops] Opening the character sheets failed:', err);
        if (active) setSheets(new Map());
      });
    return () => {
      active = false;
    };
  }, [props.campaignId, props.identity, props.ownRecords, props.sources, context.keys]);

  const sheet = sheets?.get(characterId)?.sheet ?? null;

  useEffect(() => {
    if (!characterId || !sheets) return;
    let active = true;
    (async () => {
      const response = await fetchInventory(props.campaignId, [characterId]);
      const { entries } = await openInventory(props.campaignId, response, { kind: 'owner', identity: props.identity });
      const holdings = holdingsOf(entries, characterId, context.book, sheets.get(characterId)?.sheet.equipment, context.conditions);
      return { holdings, request: openRequestsOf(entries, characterId, context.book).get(shop.id) ?? null };
    })()
      .then((next) => active && setCustomer(next))
      .catch((err) => console.error('[shops] Loading the inventory failed:', err));
    return () => {
      active = false;
    };
  }, [characterId, sheets, props.campaignId, props.identity, context.book, context.conditions, shop.id, run]);
  useRealtime(props.campaignId, LIVE_TABLES, () => setRun((count) => count + 1), { enabled: trading, throttleMs: 1000 });

  useEffect(() => {
    setBuy({});
    setSell({});
    setRepair({});
    setRepairPick({});
    setPaper(null);
    setHaggle({});
    setTried(characterId ? readTried(shop.id, characterId) : []);
  }, [characterId, shop.id]);

  const who: Customer = useMemo(() => ({ characterId, partyIds: partiesOf(characterId, context.memberships, true) }), [characterId, context.memberships]);
  // Sold to somebody else meanwhile: it is gone from the cart, too
  const papers = useMemo(() => (props.hasDocuments ? (payload.papers ?? []) : []), [props.hasDocuments, payload.papers]);
  const chosen = papers.find((entry) => entry.id === paper) ?? null;
  const chosenId = chosen?.id ?? null;
  const order: ShopOrder = useMemo(
    () => ({
      buy: Object.entries(buy)
        .filter(([, quantity]) => quantity > 0)
        .map(([stockId, quantity]) => ({ stockId, quantity })),
      sell: Object.values(sell).filter((line) => line.quantity > 0),
      ...(Object.values(repair).some((line) => line.quantity > 0) ? { repair: Object.values(repair).filter((line) => line.quantity > 0) } : {}),
      ...(chosenId ? { papers: [chosenId] } : {}),
      haggle: Object.fromEntries(
        Object.entries(haggle).filter(([key]) => (key.startsWith('buy:') ? (buy[key.slice(4)] ?? 0) > 0 : key.startsWith('paper:') ? key.slice(6) === chosenId : (sell[key.slice(5)]?.quantity ?? 0) > 0)),
      ),
    }),
    [buy, sell, repair, chosenId, haggle],
  );
  const empty = order.buy.length === 0 && order.sell.length === 0 && !order.repair && !order.papers;
  const priced = useMemo(() => (empty ? null : priceOrder(payload, order, context.infoOf, who, context.stages)), [empty, payload, order, context, who]);
  const payment: Purse | null = useMemo(() => {
    if (!priced || !customer) return null;
    if (priced.total > 0) return takeFromPurse(customer.holdings.coins, copperToCoins(priced.total, context.book), context.book);
    return priced.total < 0 ? copperToCoins(-priced.total, context.book) : {};
  }, [priced, customer, context.book]);

  const price = (copper: number) => priceLabel(copper, context, dictionary, props.lang);
  const label = (ref: string, name?: string) => name ?? context.itemLabel(ref);
  const held = useCallback(
    (ref: string, condition?: string) =>
      (customer?.holdings.items ?? []).filter((item) => 'ref' in item && item.ref === ref && (item.condition ?? '') === (condition ?? '')).reduce((sum, item) => sum + item.quantity, 0),
    [customer],
  );

  const roll = (key: string, itemName: string) => {
    if (!sheet || tried.includes(key)) return;
    const entry = roller.d20('check', formatMessage(t.haggleLabel, { item: itemName }), sheet.skills.persuasion.bonus, 'cha', undefined, { booked: true });
    if (!entry) return;
    const next = [...tried, key];
    setTried(next);
    try {
      sessionStorage.setItem(triedKey(shop.id, characterId), JSON.stringify(Object.fromEntries(next.map((item) => [item, true]))));
    } catch {
      // Private mode: the try still counts for this page
    }
    setHaggle((current) => ({ ...current, [key]: entry.total }));
    const shift = haggleShift(entry.total, payload.haggle.dc);
    showToast(shift < 0 ? formatMessage(t.haggleWon, { percent: -shift }) : shift > 0 ? formatMessage(t.haggleLost, { percent: shift }) : t.haggleEven, shift > 0 ? 'warning' : 'success');
  };

  const send = async () => {
    if (!priced || !payment || priced.problems.length > 0) return;
    setBusy(true);
    try {
      // What is bought today comes in today's version, however old the shop's line is
      const bought = priced.bought.map((line) => ({ ...line, ref: context.currentRef(line.ref) }));
      await requestShopTrade(props.campaignId, context.keys, props.identity, shop.id, characterId, order, { ...priced, bought }, payment);
      showToast(t.sent);
      setBuy({});
      setSell({});
      setRepair({});
      setPaper(null);
      setRun((count) => count + 1);
    } catch (err) {
      console.error('[shops] Sending the request failed:', err);
      const waiting = err instanceof InventoryError && err.status === 409;
      showToast(waiting ? t.requestWaiting : t.sendFailed, waiting ? 'warning' : 'danger');
    } finally {
      setBusy(false);
    }
  };

  const withdraw = async () => {
    const distributionId = customer?.request?.entry.distributionId;
    if (!distributionId) return;
    setBusy(true);
    try {
      await decideShopRequest(props.campaignId, distributionId, 'withdrawn');
      showToast(t.withdrawn);
      setRun((count) => count + 1);
    } catch (err) {
      if (isAlreadyDecided(err)) {
        showToast(t.decisions.gone, 'info');
        return setRun((count) => count + 1);
      }
      console.error('[shops] Withdrawing the request failed:', err);
      showToast(t.sendFailed, 'danger');
    } finally {
      setBusy(false);
    }
  };

  const haggleButton = (key: string, itemName: string) =>
    trading && payload.haggle.enabled && payload.open ? (
      tried.includes(key) ? (
        <span className="text-2xs text-fg-muted">{haggle[key] !== undefined ? formatMessage(t.haggleResult, { total: haggle[key] }) : t.haggleTried}</span>
      ) : (
        <Button variant="ghost" size="sm" icon="dices" onClick={() => roll(key, itemName)} disabled={!sheet}>
          {t.haggle}
        </Button>
      )
    ) : null;

  // Sold and repaired pieces leave together, so both count against what the character holds
  const handedOver = (ref: string, condition?: string) => (sell[sellKey(ref, condition)]?.quantity ?? 0) + (repair[sellKey(ref, condition)]?.quantity ?? 0);
  const overdrawn = (customer?.holdings.items ?? []).some((item) => 'ref' in item && handedOver(item.ref, item.condition) > held(item.ref, item.condition));
  const fallbackStage = defaultStage(context.stages);
  const stageText = (id: string | undefined) => stageLabel(context, dictionary, id) ?? stageLabel(context, dictionary, fallbackStage?.id) ?? '';
  const smith = payload.smith;
  const repairable = (customer?.holdings.items ?? []).flatMap((item) => {
    if (!('ref' in item)) return [];
    const targets = repairTargets(payload, context.infoOf(item.ref), context.stages, item.condition);
    return targets.length === 0 ? [] : [{ ref: item.ref, condition: item.condition, quantity: item.quantity, targets }];
  });

  const sellable = (customer?.holdings.items ?? []).flatMap((item) => {
    if (!('ref' in item)) return [];
    const unit = sellPrice(payload, item.ref, item.condition, context.infoOf(item.ref), who, context.stages);
    return unit === null ? [] : [{ ref: item.ref, condition: item.condition, quantity: item.quantity, unit }];
  });

  return (
    <div className="space-y-5">
      {!props.isDm && props.ownRecords.length === 0 && <Alert tone="info">{playersUnread() ?? t.noCharacter}</Alert>}
      {trading && props.ownRecords.length > 1 && (
        <SelectField label={t.character} value={characterId} onChange={setCharacterId} options={props.ownRecords.map((record) => ({ value: record.id, label: context.characters.find((entry) => entry.id === record.id)?.name ?? t.unknown }))} />
      )}
      {trading && customer && (
        <p className="text-xs text-fg-secondary">{formatMessage(t.purse, { amount: Object.keys(customer.holdings.coins).length ? formatPurse(customer.holdings.coins, context.book, dictionary.currencies, props.lang) : t.nothing })}</p>
      )}

      <section className="space-y-2" aria-labelledby="shop-stock">
        <h3 id="shop-stock" className="text-xs font-semibold uppercase tracking-wider text-fg-muted">
          {t.stock}
        </h3>
        {payload.stock.length === 0 ? (
          <p className="text-sm text-fg-muted">{t.stockEmpty}</p>
        ) : (
          <ul className="divide-y divide-line-subtle rounded-md border border-line-subtle">
            {payload.stock.map((line) => {
              const unit = buyPrice(payload, line, context.infoOf(line.ref), who, context.stages);
              const inCart = buy[line.id] ?? 0;
              const soldOut = line.quantity !== null && line.quantity <= inCart;
              const stage = stageLabel(context, dictionary, line.condition);
              const name = label(line.ref, line.name);
              const wearers = context.wearersOf(line.ref);
              return (
                <li key={line.id} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
                  <span className="min-w-0 flex-1">
                    <span className="block text-fg">
                      {name}
                      {stage && <span className="text-fg-muted"> ({stage})</span>}
                    </span>
                    <span className="block text-2xs text-fg-muted">{line.quantity === null ? t.unlimited : line.quantity === 0 ? t.soldOut : formatMessage(t.inStock, { count: line.quantity })}</span>
                    {wearers && (
                      <span className="block text-2xs text-fg-muted">
                        {dictionary.wearers.fact}: {wearers}
                      </span>
                    )}
                  </span>
                  <span className="text-sm font-medium text-heading">{unit === null ? t.notForSale : price(unit)}</span>
                  {trading && payload.open && unit !== null && (
                    <Button variant="secondary" size="sm" icon="shopping-cart" disabled={soldOut || line.quantity === 0} onClick={() => setBuy((current) => ({ ...current, [line.id]: (current[line.id] ?? 0) + 1 }))}>
                      {t.addToCart}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {papers.length > 0 && (
        <ShopShelf papers={papers} price={(entry) => price(paperPrice(payload, entry, who))} titleOf={props.titleOf} chosen={chosenId} onChoose={trading && payload.open ? setPaper : null} onRead={props.onRead} reading={props.reading} dictionary={dictionary} />
      )}

      {trading && payload.open && (
        <section className="space-y-2" aria-labelledby="shop-sell">
          <h3 id="shop-sell" className="text-xs font-semibold uppercase tracking-wider text-fg-muted">
            {t.sellHeading}
          </h3>
          {payload.buyback > 0 && payload.services && (
            <p className="text-xs text-fg-secondary">{formatMessage(t.buys, { list: new Intl.ListFormat(props.lang, { type: 'conjunction' }).format(shopServices(payload).buys.map((category) => t.services[category])) })}</p>
          )}
          {payload.buyback === 0 || (payload.services && payload.services.buys.length === 0) ? (
            <p className="text-sm text-fg-muted">{t.notBuying}</p>
          ) : sellable.length === 0 ? (
            <p className="text-sm text-fg-muted">{t.sellEmpty}</p>
          ) : (
            <ul className="divide-y divide-line-subtle rounded-md border border-line-subtle">
              {sellable.map((item) => {
                const key = sellKey(item.ref, item.condition);
                const inCart = sell[key]?.quantity ?? 0;
                const stage = stageLabel(context, dictionary, item.condition);
                return (
                  <li key={key} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
                    <span className="min-w-0 flex-1">
                      <span className="block text-fg">
                        {label(item.ref)}
                        {stage && <span className="text-fg-muted"> ({stage})</span>}
                      </span>
                      <span className="block text-2xs text-fg-muted">{formatMessage(t.youHave, { count: item.quantity })}</span>
                    </span>
                    <span className="text-sm font-medium text-heading">{price(item.unit)}</span>
                    <Button
                      variant="secondary"
                      size="sm"
                      icon="hand-coins"
                      disabled={inCart >= item.quantity}
                      onClick={() => setSell((current) => ({ ...current, [key]: { ref: item.ref, ...(item.condition ? { condition: item.condition } : {}), quantity: inCart + 1 } }))}
                    >
                      {t.sell}
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {trading && payload.open && smith && context.stages.length > 0 && shopServices(payload).repairs.length > 0 && (
        <section className="space-y-2" aria-labelledby="shop-repair">
          <h3 id="shop-repair" className="flex flex-wrap items-center gap-2 text-xs font-semibold uppercase tracking-wider text-fg-muted">
            {t.repairHeading}
            <Tag variant="gold">{dictionary.ui.houseRule}</Tag>
          </h3>
          <p className="text-xs text-fg-secondary">
            {formatMessage(t.repairModes[smith.mode], { bonus: smith.bonus, default: stageText(fallbackStage?.id) })} {formatMessage(t.repairBest, { stage: stageText(smith.best) })}
          </p>
          {repairable.length === 0 ? (
            <p className="text-sm text-fg-muted">{t.repairEmpty}</p>
          ) : (
            <ul className="divide-y divide-line-subtle rounded-md border border-line-subtle">
              {repairable.map((item) => {
                const key = sellKey(item.ref, item.condition);
                const target = repairPick[key] && item.targets.some((stage) => stage.id === repairPick[key]) ? repairPick[key] : item.targets[item.targets.length - 1].id;
                const unit = repairPrice(payload, item.ref, item.condition, target, context.infoOf(item.ref), who, context.stages);
                const inCart = repair[key]?.quantity ?? 0;
                const name = label(item.ref);
                return (
                  <li key={key} className="flex flex-wrap items-end gap-3 px-3 py-2 text-sm">
                    <span className="min-w-0 flex-1">
                      <span className="block text-fg">
                        {name}
                        <span className="text-fg-muted"> ({stageText(item.condition)})</span>
                      </span>
                      <span className="block text-2xs text-fg-muted">{formatMessage(t.youHave, { count: item.quantity })}</span>
                    </span>
                    <SelectField
                      label={formatMessage(t.repairTarget, { item: name })}
                      value={target}
                      onChange={(value) => setRepairPick((current) => ({ ...current, [key]: value }))}
                      options={item.targets.map((stage) => ({ value: stage.id, label: stageText(stage.id) }))}
                    />
                    <span className="pb-2 text-sm font-medium text-heading">{unit === null ? t.notForSale : price(unit)}</span>
                    <Button
                      variant="secondary"
                      size="sm"
                      icon="wrench"
                      disabled={unit === null || handedOver(item.ref, item.condition) >= item.quantity}
                      onClick={() => setRepair((current) => ({ ...current, [key]: { ref: item.ref, ...(item.condition ? { condition: item.condition } : {}), target, quantity: (current[key]?.target === target ? inCart : 0) + 1 } }))}
                    >
                      {t.repairAdd}
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="text-2xs text-fg-muted">{t.repairHint}</p>
        </section>
      )}

      {trading && customer?.request && (
        <Alert tone="info">
          <span className="flex flex-wrap items-center justify-between gap-2">
            <span>{Object.keys(customer.request.change.shop?.order.haggle ?? {}).length > 0 ? t.requestHaggled : t.requestOpen}</span>
            <Button variant="ghost" size="sm" onClick={() => void withdraw()} busy={busy}>
              {t.withdraw}
            </Button>
          </span>
        </Alert>
      )}

      {trading && !empty && priced && (
        <section {...OCCUPIED} className="space-y-3 rounded-md border border-line-accent bg-surface-sunken p-4" aria-labelledby="shop-cart">
          <h3 id="shop-cart" className="font-serif text-base font-bold text-heading">
            {t.cart}
          </h3>
          <ul className="space-y-2">
            {priced.bought.map((line) => {
              const stock = payload.stock.find((entry) => entry.id === line.stockId);
              const key = haggleKey('buy', line.stockId ?? '');
              const name = label(line.ref, stock?.name);
              return (
                <li key={key} className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="min-w-0 flex-1 text-fg">{formatMessage(t.cartBuy, { count: line.quantity, item: name })}</span>
                  {haggleButton(key, name)}
                  <span className="font-medium text-heading">{price(lineTotal(line))}</span>
                  <Button variant="ghost" size="sm" icon="minus" aria-label={t.remove} onClick={() => setBuy((current) => ({ ...current, [line.stockId ?? '']: Math.max(0, (current[line.stockId ?? ''] ?? 0) - 1) }))} />
                </li>
              );
            })}
            {chosen &&
              priced.papers.map((line) => {
                const key = paperHaggleKey(line.id);
                const name = paperName(chosen.look, dictionary);
                return (
                  <li key={key} className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="min-w-0 flex-1 text-fg">{formatMessage(t.papers.ordered, { paper: name })}</span>
                    {haggleButton(key, name)}
                    <span className="font-medium text-heading">{price(line.price)}</span>
                    <Button variant="ghost" size="sm" icon="minus" aria-label={formatMessage(t.papers.take, { paper: name })} onClick={() => setPaper(null)} />
                  </li>
                );
              })}
            {priced.sold.map((line) => {
              const key = sellKey(line.ref, line.condition);
              const name = label(line.ref);
              return (
                <li key={key} className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="min-w-0 flex-1 text-fg">{formatMessage(t.cartSell, { count: line.quantity, item: name })}</span>
                  {haggleButton(haggleKey('sell', line.ref, line.condition), name)}
                  <span className="font-medium text-success">{price(lineTotal(line))}</span>
                  <Button
                    variant="ghost"
                    size="sm"
                    icon="minus"
                    aria-label={t.remove}
                    onClick={() => setSell((current) => ({ ...current, [key]: { ...current[key], quantity: Math.max(0, (current[key]?.quantity ?? 0) - 1) } }))}
                  />
                </li>
              );
            })}
            {priced.repaired.map((line) => {
              const key = sellKey(line.ref, line.from);
              return (
                <li key={`repair:${key}`} className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="min-w-0 flex-1 text-fg">{formatMessage(t.cartRepair, { count: line.quantity, item: label(line.ref), from: stageText(line.from), to: stageText(line.target) })}</span>
                  <span className="font-medium text-heading">{price(lineTotal(line))}</span>
                  <Button
                    variant="ghost"
                    size="sm"
                    icon="minus"
                    aria-label={t.remove}
                    onClick={() => setRepair((current) => ({ ...current, [key]: { ...current[key], quantity: Math.max(0, (current[key]?.quantity ?? 0) - 1) } }))}
                  />
                </li>
              );
            })}
          </ul>
          <p className="text-sm font-semibold text-heading">
            {priced.total > 0 ? formatMessage(t.youPay, { amount: price(priced.total) }) : priced.total < 0 ? formatMessage(t.youGet, { amount: price(-priced.total) }) : t.even}
          </p>
          {priced.problems.length > 0 && <Alert tone="warning">{priced.problems.map((problem) => t.reasons[problem]).join(' ')}</Alert>}
          {payment === null && <Alert tone="warning">{t.cantAfford}</Alert>}
          {overdrawn && <Alert tone="warning">{t.notEnoughItems}</Alert>}
          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="primary"
              icon="check"
              busy={busy}
              disabled={payment === null || priced.problems.length > 0 || customer?.request !== null || overdrawn}
              onClick={() => void send()}
            >
              {t.send}
            </Button>
            <span className="text-2xs text-fg-muted">{t.sendHint}</span>
          </div>
        </section>
      )}
    </div>
  );
}
