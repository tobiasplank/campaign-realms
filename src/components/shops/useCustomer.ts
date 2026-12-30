/**
 * The customer side of the shops (phase H; redesign): what the member's own
 * characters hold, which of their orders wait, and a cart per shop and
 * character with haggling, sent as the request an open DM browser books. One
 * haggling check per item and visit (kept for the browser tab, so reloading
 * doesn't give another try).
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
import { addPurses, takeFromPurse, type Purse } from '../../lib/campaign/currency';
import { InventoryError, decideShopRequest, fetchInventory, holdingsOf, isAlreadyDecided, openInventory, type OpenedEntry } from '../../lib/campaign/inventoryStore';
import { partiesOf } from '../../lib/campaign/parties';
import { loadCharacterSheets, type DerivedSheet } from '../../lib/encounters/initiative';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { openRequestsOf, requestShopTrade, type OpenShop } from '../../lib/shops';
import { haggleShift, priceOrder, type Customer, type ShopOrder } from '../../lib/shops/order';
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

const EMPTY_CART: Cart = { buy: {}, sell: {}, repair: {}, paper: null, haggle: {} };
const NO_PAPERS: readonly ShopPaper[] = [];
const LIVE_TABLES = ['campaign_inventory_entries'] as const;

export const heldKey = (ref: string, condition?: string) => `${ref}@${condition ?? ''}`;
const triedKey = (shopId: string, characterId: string) => `realm-haggle:${shopId}:${characterId}`;

function readTried(shopId: string, characterId: string): string[] {
  try {
    const value = JSON.parse(sessionStorage.getItem(triedKey(shopId, characterId)) ?? '{}') as unknown;
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? Object.keys(value) : [];
  } catch {
    return [];
  }
}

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
  const [carts, setCarts] = useState<Record<string, Cart>>({});
  const [tried, setTried] = useState<string[]>([]);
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

  useEffect(() => setTried(shopId && characterId ? readTried(shopId, characterId) : []), [characterId, shopId]);

  const sheet = sheets?.get(characterId)?.sheet ?? null;
  const holdings: Holdings | null = useMemo(
    () => (entries && sheets && characterId ? holdingsOf(entries, characterId, context.book, sheets.get(characterId)?.sheet.equipment, context.conditions) : null),
    [entries, sheets, characterId, context.book, context.conditions],
  );
  const waiting: WaitingOrder[] = useMemo(
    () =>
      ownRecords.flatMap((record) =>
        [...openRequestsOf(entries ?? [], record.id, context.book)].map(([id, request]) => ({
          shopId: id,
          characterId: record.id,
          haggled: Object.keys(request.change.shop?.order.haggle ?? {}).length > 0,
          distributionId: request.entry.distributionId,
        })),
      ),
    [entries, ownRecords, context.book],
  );
  const here = waiting.find((order) => order.shopId === shopId && order.characterId === characterId) ?? null;

  const cartKey = `${shopId}:${characterId}`;
  const cart = carts[cartKey] ?? EMPTY_CART;
  const change = useCallback((next: (cart: Cart) => Cart) => setCarts((all) => ({ ...all, [cartKey]: next(all[cartKey] ?? EMPTY_CART) })), [cartKey]);

  const payload = shop?.payload ?? null;
  // Sold to somebody else meanwhile: it is gone from the cart, too
  const papers = hasDocuments ? (payload?.papers ?? NO_PAPERS) : NO_PAPERS;
  const paper = papers.find((entry) => entry.id === cart.paper) ?? null;
  const paperId = paper?.id ?? null;
  const who: Customer = useMemo(() => ({ characterId, partyIds: partiesOf(characterId, context.memberships, true) }), [characterId, context.memberships]);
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
  const overdrawn = [...Object.values(cart.sell), ...Object.values(cart.repair)].some((line) => handedOver(line.ref, line.condition) > held(line.ref, line.condition));

  const roll = (key: string, itemName: string) => {
    if (!sheet || !payload || tried.includes(key)) return;
    const entry = roller.d20('check', formatMessage(t.haggleLabel, { item: itemName }), sheet.skills.persuasion.bonus, 'cha', undefined, { booked: true });
    if (!entry) return;
    const next = [...tried, key];
    setTried(next);
    try {
      sessionStorage.setItem(triedKey(shopId, characterId), JSON.stringify(Object.fromEntries(next.map((item) => [item, true]))));
    } catch {
      // Private mode: the try still counts for this page
    }
    change((current) => ({ ...current, haggle: { ...current.haggle, [key]: entry.total } }));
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
      change((current) => ({ ...EMPTY_CART, haggle: current.haggle }));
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
    who,
    papers,
    paper,
    cart,
    empty,
    priced,
    payment,
    held,
    handedOver,
    overdrawn,
    tried,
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
