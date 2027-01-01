/**
 * The customer side of the shops (phase H; redesign): what the member's own
 * characters hold, which of their orders wait, and a cart per shop and
 * character with haggling, sent as the request an open DM browser books. One
 * haggling check per item and visit (`src/lib/shops/haggled.ts`).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRoller } from '../play/useRoller';
import type { ShopContext, ShopLabels } from './context';
import type { TranslationDictionary } from '../../i18n/en';
import type { Identity } from '../../lib/crypto/identity';
import type { CharacterRecord } from '../../lib/characters/wire';
import type { ContentSource } from '../../lib/rules/srd521/content';
import type { Holdings } from '../../lib/campaign/inventory';
import { copperToCoins } from '../../lib/campaign/inventory';
import { contentKey } from '../../lib/srd/content';
import { addPurses, takeFromPurse, type Purse } from '../../lib/campaign/currency';
import { InventoryError, decideShopRequest, fetchInventory, holdingsOf, isAlreadyDecided, openInventory, type OpenedEntry } from '../../lib/campaign/inventoryStore';
import { partiesOf } from '../../lib/campaign/parties';
import { loadCharacterSheets, type DerivedSheet } from '../../lib/encounters/initiative';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { openRequestsOf, requestShopTrade, type OpenShop } from '../../lib/shops';
import { haggleTotals, readHaggled, storeHaggled, type Haggled } from '../../lib/shops/haggled';
import { haggleShift, priceOrder, type Customer, type ShopOrder } from '../../lib/shops/order';
import { costsOtherwise, refusedOrder } from '../../lib/shops/refusedOrder';
import type { ShopPaper } from '../../lib/shops/shop';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';

export interface HandedLine {
  ref: string;
  condition?: string;
  quantity: number;
}

export interface Cart {
  /** Pieces by stock line */
  buy: Record<string, number>;
  /** By held line (`heldKey`) */
  sell: Record<string, HandedLine>;
  repair: Record<string, HandedLine & { target: string }>;
  paper: string | null;
  /** Totals of haggling rolls by `haggleKey` */
  haggle: Record<string, number>;
}

type CartLines = Omit<Cart, 'haggle'>;

const EMPTY_CART: CartLines = { buy: {}, sell: {}, repair: {}, paper: null };
const NO_PAPERS: readonly ShopPaper[] = [];
const LIVE_TABLES = ['campaign_inventory_entries'] as const;

export const heldKey = (ref: string, condition?: string) => `${ref}@${condition ?? ''}`;
const tabStore = () => sessionStorage;

/** The cart with this line at `quantity`; without it at 0 */
function withLine<T>(lines: Record<string, T>, key: string, line: T | null): Record<string, T> {
  const { [key]: _old, ...rest } = lines;
  return line === null ? rest : key in lines ? { ...lines, [key]: line } : { ...rest, [key]: line };
}

export interface CustomerProps {
  shop: OpenShop | null;
  t: ShopLabels;
  dictionary: TranslationDictionary;
  userId: string;
  campaignId: string;
  identity: Identity;
  context: ShopContext;
  ownRecords: CharacterRecord[];
  /** SRD content for deriving the sheets of own characters */
  sources: ContentSource[];
  /** Whether the campaign has documents, so papers can be sold */
  hasDocuments: boolean;
}

export interface WaitingOrder {
  shopId: string;
  characterId: string;
  haggled: boolean;
  distributionId: string | null;
}

export type CustomerState = ReturnType<typeof useCustomer>;

export function useCustomer({ shop, t, dictionary, userId, campaignId, identity, context, ownRecords, sources, hasDocuments }: CustomerProps) {
  const [characterId, setCharacterId] = useState<string>(ownRecords[0]?.id ?? '');
  const [sheets, setSheets] = useState<Map<string, DerivedSheet> | null>(null);
  const [entries, setEntries] = useState<readonly OpenedEntry[] | null>(null);
  const [run, setRun] = useState(0);
  const [carts, setCarts] = useState<Record<string, CartLines>>({});
  // Rolls of this page, by cart; before the first one what the tab remembers
  const [rolls, setRolls] = useState<Record<string, Haggled>>({});
  const [busy, setBusy] = useState(false);
  const roller = useRoller(userId, 'shop', dictionary);
  const again = () => setRun((count) => count + 1);
  const shopId = shop?.id ?? '';

  useEffect(() => {
    if (ownRecords.length === 0) return;
    let active = true;
    loadCharacterSheets({ campaignId, keys: context.keys, identity, sources, own: ownRecords, shared: [] })
      .then((loaded) => active && setSheets(loaded))
      .catch((err) => {
        console.error('[shops] Opening the character sheets failed:', err);
        if (active) setSheets(new Map());
      });
    return () => {
      active = false;
    };
  }, [campaignId, identity, ownRecords, sources, context.keys]);

  useEffect(() => {
    if (ownRecords.length === 0) return;
    let active = true;
    fetchInventory(
      campaignId,
      ownRecords.map((record) => record.id),
    )
      .then((response) => openInventory(campaignId, response, { kind: 'owner', identity }))
      .then((opened) => active && setEntries(opened.entries))
      .catch((err) => console.error('[shops] Loading the inventory failed:', err));
    return () => {
      active = false;
    };
  }, [campaignId, identity, ownRecords, run]);
  useRealtime(campaignId, LIVE_TABLES, again, { enabled: ownRecords.length > 0, throttleMs: 1000 });

  const sheet = sheets?.get(characterId)?.sheet ?? null;
  const holdings: Holdings | null = useMemo(
    () => (entries && sheets && characterId ? holdingsOf(entries, characterId, context.book, sheets.get(characterId)?.sheet.equipment, context.conditions) : null),
    [entries, sheets, characterId, context.book, context.conditions],
  );
  const requests = useMemo(() => ownRecords.flatMap(({ id }) => [...openRequestsOf(entries ?? [], id, context.book)].map(([shopOf, request]) => ({ shopOf, characterId: id, request }))), [entries, ownRecords, context.book]);
  const waiting: WaitingOrder[] = useMemo(
    () =>
      requests.map(({ shopOf, characterId: owner, request }) => ({
        shopId: shopOf,
        characterId: owner,
        haggled: Object.keys(request.change.shop?.order.haggle ?? {}).length > 0,
        distributionId: request.entry.distributionId,
      })),
    [requests],
  );
  const here = waiting.find((order) => order.shopId === shopId && order.characterId === characterId) ?? null;

  const cartKey = `${shopId}:${characterId}`;
  const haggled = useMemo(() => rolls[cartKey] ?? readHaggled(tabStore, shopId, characterId), [rolls, cartKey, shopId, characterId]);
  const lines = carts[cartKey] ?? EMPTY_CART;
  // A result from before the shop stopped haggling would hold up the order
  const haggles = shop?.payload.haggle.enabled === true;
  const cart: Cart = useMemo(() => ({ ...lines, haggle: haggles ? haggleTotals(haggled) : {} }), [lines, haggled, haggles]);
  const change = useCallback((next: (cart: CartLines) => CartLines) => setCarts((all) => ({ ...all, [cartKey]: next(all[cartKey] ?? EMPTY_CART) })), [cartKey]);

  const payload = shop?.payload ?? null;
  // Sold to somebody else meanwhile: it is gone from the cart, too
  const papers = hasDocuments ? (payload?.papers ?? NO_PAPERS) : NO_PAPERS;
  const paper = papers.find((entry) => entry.id === cart.paper) ?? null;
  const paperId = paper?.id ?? null;
  const who: Customer = useMemo(() => ({ characterId, partyIds: partiesOf(characterId, context.memberships, true) }), [characterId, context.memberships]);
  /** The last order here, when it was declined */
  const refused = useMemo(() => {
    const last = here ? null : refusedOrder(entries ?? [], characterId, shopId, Date.now());
    return last && payload ? { characterId, price: costsOtherwise(last, payload, context.infoOf, who, context.stages, context.book) } : null;
  }, [here, entries, characterId, shopId, payload, context, who]);
  const order: ShopOrder = useMemo(() => {
    const repair = Object.values(cart.repair);
    return {
      buy: Object.entries(cart.buy).map(([stockId, quantity]) => ({ stockId, quantity })),
      sell: Object.values(cart.sell),
      ...(repair.length > 0 ? { repair } : {}),
      ...(paperId ? { papers: [paperId] } : {}),
      haggle: Object.fromEntries(Object.entries(cart.haggle).filter(([key]) => (key.startsWith('buy:') ? key.slice(4) in cart.buy : key.startsWith('paper:') ? key.slice(6) === paperId : key.slice(5) in cart.sell))),
    };
  }, [cart, paperId]);
  const empty = order.buy.length === 0 && order.sell.length === 0 && !order.repair && !order.papers;
  const priced = useMemo(() => (empty || !payload ? null : priceOrder(payload, order, context.infoOf, who, context.stages)), [empty, payload, order, context, who]);
  /** The coins that change hands: negative ones leave the purse; null when it doesn't hold enough */
  const payment: Purse | null = useMemo(() => {
    if (!priced || !holdings) return null;
    if (priced.total > 0) return takeFromPurse(holdings.coins, copperToCoins(priced.total, context.book), context.book);
    return priced.total < 0 ? copperToCoins(-priced.total, context.book) : {};
  }, [priced, holdings, context.book]);

  /** What the character holds of an item in this stage */
  const held = (ref: string, condition?: string) =>
    (holdings?.items ?? []).filter((item) => 'ref' in item && item.ref === ref && (item.condition ?? '') === (condition ?? '')).reduce((sum, item) => sum + item.quantity, 0);
  // Sold and repaired pieces leave together, so both count against what the character holds
  const handedOver = (ref: string, condition?: string) => (cart.sell[heldKey(ref, condition)]?.quantity ?? 0) + (cart.repair[heldKey(ref, condition)]?.quantity ?? 0);
  /** Pieces of an item on their way out, whatever their stage, of this character and of the member's others: in every cart and in orders that wait */
  const leaving = (ref: string) => {
    const kind = contentKey(ref);
    const inCarts = Object.entries(carts).map(([key, lines]) => ({ here: key.endsWith(`:${characterId}`), sell: Object.values(lines.sell) }));
    const ordered = requests.map(({ characterId: owner, request }) => ({ here: owner === characterId, sell: request.change.shop?.order.sell ?? [] }));
    const pieces = (side: boolean) => [...inCarts, ...ordered].flatMap(({ here: own, sell }) => (own === side ? sell : [])).reduce((sum, line) => sum + (contentKey(line.ref) === kind ? line.quantity : 0), 0);
    return { here: pieces(true), elsewhere: pieces(false) };
  };
  const overdrawn = [...Object.values(cart.sell), ...Object.values(cart.repair)].some((line) => handedOver(line.ref, line.condition) > held(line.ref, line.condition));

  const roll = (key: string, itemName: string) => {
    if (!sheet || !payload || key in haggled) return;
    const entry = roller.d20('check', formatMessage(t.haggleLabel, { item: itemName }), sheet.skills.persuasion.bonus, 'cha', undefined, { booked: true });
    if (!entry) return;
    const next = { ...haggled, [key]: entry.total };
    setRolls((all) => ({ ...all, [cartKey]: next }));
    storeHaggled(tabStore, shopId, characterId, next);
  };

  /** Says whether the request is on its way */
  const send = async (): Promise<boolean> => {
    if (!priced || !payment || priced.problems.length > 0) return false;
    setBusy(true);
    try {
      // What is bought today comes in today's version, however old the shop's line is
      const bought = priced.bought.map((line) => ({ ...line, ref: context.currentRef(line.ref) }));
      await requestShopTrade(campaignId, context.keys, identity, shopId, characterId, order, { ...priced, bought }, payment);
      showToast(t.sent);
      change(() => EMPTY_CART);
      again();
      return true;
    } catch (err) {
      console.error('[shops] Sending the request failed:', err);
      const isWaiting = err instanceof InventoryError && err.status === 409;
      showToast(isWaiting ? t.requestWaiting : t.sendFailed, isWaiting ? 'warning' : 'danger');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const withdraw = async ({ distributionId }: WaitingOrder) => {
    if (!distributionId) return;
    setBusy(true);
    try {
      await decideShopRequest(campaignId, distributionId, 'withdrawn');
      showToast(t.withdrawn);
      again();
    } catch (err) {
      if (isAlreadyDecided(err)) {
        showToast(t.decisions.gone, 'info');
        return again();
      }
      console.error('[shops] Withdrawing the request failed:', err);
      showToast(t.withdrawFailed, 'danger');
    } finally {
      setBusy(false);
    }
  };

  return {
    characterId,
    setCharacterId,
    /** The member's own characters that can trade */
    choices: ownRecords.map((record) => record.id),
    /** Whether the character may trade here at all */
    trading: characterId !== '' && payload?.open === true,
    canRoll: sheet !== null,
    holdings,
    /** The purse after paying; null while that is unknown or too little is there */
    after: holdings && payment ? addPurses(holdings.coins, payment) : null,
    waiting,
    /** The order that waits in this shop for this character */
    here,
    refused,
    who,
    papers,
    paper,
    cart,
    empty,
    priced,
    payment,
    held,
    handedOver,
    leaving,
    overdrawn,
    /** What was haggled over already */
    tried: Object.keys(haggled),
    busy,
    buy: (stockId: string, quantity: number) => change((current) => ({ ...current, buy: withLine(current.buy, stockId, quantity > 0 ? quantity : null) })),
    sell: (line: HandedLine) => change((current) => ({ ...current, sell: withLine(current.sell, heldKey(line.ref, line.condition), line.quantity > 0 ? line : null) })),
    repair: (line: HandedLine & { target: string }) => change((current) => ({ ...current, repair: withLine(current.repair, heldKey(line.ref, line.condition), line.quantity > 0 ? line : null) })),
    choosePaper: (id: string | null) => change((current) => ({ ...current, paper: id })),
    roll,
    send,
    withdraw,
  };
}

/** How far a roll moved the price, in percent; negative is better for the customer */
export const shiftOf = (shop: OpenShop, total: number) => haggleShift(total, shop.payload.haggle.dc);
