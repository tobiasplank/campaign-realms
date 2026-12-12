/**
 * Loading and saving shops (phase H), the automatic booking of shop requests
 * and undoing trades.
 *
 * - A shop is campaign content of kind 'shop' for all members, DM roles
 *   (hidden) or an audience of parties and characters; its cash, notes and
 *   journal are a 'shop_secret' row (DM key). Audiences follow party changes
 *   through `reconcileShopAudiences` (workspace reconciler).
 * - Customers send a pending ledger entry of kind 'shop' with their order.
 *   Every open DM browser runs `processShopRequests`: it prices the order
 *   with the current shop, books it (stock, cash, journal) or declines it.
 *   Without a DM online the request waits.
 * - Undo writes a counter entry of a DM role (the exact coins and items of
 *   the request, inverted) and restores stock and cash.
 */
import type { Identity } from '../crypto/identity';
import { ensureCampaignKeys, type CampaignKeys } from '../campaign/keys';
import { campaignPath } from '../campaign/invites';
import { uuidV7 } from '../crypto/campaignContent';
import { ContentRequestError, deleteCampaignContent, fetchCampaignContent, openCampaignContent, saveCampaignContent, type ContentHandle } from '../campaignContent/client';
import { loadCampaignLibrary, saveWithRetry } from '../campaignContent/library';
import type { ContentRecord } from '../campaignContent/wire';
import type { CampaignContentVisibility } from '../../types/database.types';
import { audiencePlan, fetchWikiRecipients, type WikiRecipients } from '../wiki/store';
import { STANDARD_CURRENCY, currencyOf, defaultCurrencyBook, purseValue, splitCoinKey, type CurrencyBook, type Purse } from '../campaign/currency';
import { loadCurrencyBook } from '../campaign/currencyStore';
import { fetchMemberships, partiesOf } from '../campaign/parties';
import {
  countingChanges,
  decideShopRequest,
  fetchInventory,
  fetchPendingInventory,
  openInventory,
  openShopRequests,
  recordInventoryChanges,
  recordShopRequest,
  type OpenedEntry,
} from '../campaign/inventoryStore';
import { applyInventoryChanges, type InventoryChange } from '../campaign/inventory';
import { activeStages } from '../items/conditions';
import { loadConditionSettings } from '../items/conditionStore';
import type { ItemData } from '../srd/schema';
import { addJournalEvent, emptyShopSecret, type BaseStockLine, type ShopEvent, type ShopPayload, type ShopSecretPayload } from './shop';
import { bookCash, bookStock, checkTrade, restockShop, plunderShop, itemInfoOf, orderItems, type Customer, type ItemInfo, type PricedOrder, type ShopOrder } from './order';

export type ShopVisibility = Extract<CampaignContentVisibility, 'party' | 'gm' | 'selected'>;

export interface OpenShop {
  id: string;
  visibility: CampaignContentVisibility;
  payload: ShopPayload;
  updatedAt: string;
  handle: ContentHandle;
  record: ContentRecord;
  /** DM roles: cash, notes and journal */
  secret: { id: string; payload: ShopSecretPayload; handle: ContentHandle } | null;
}

export async function loadShops(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<OpenShop[]> {
  const records = await fetchCampaignContent(campaignId, ['shop', 'shop_secret']);
  const shops: Omit<OpenShop, 'secret'>[] = [];
  const secrets = new Map<string, NonNullable<OpenShop['secret']>>();
  await Promise.all(
    records.map(async (record) => {
      const opened = await openCampaignContent(record, keys, identity).catch(() => null);
      if (!opened?.ok) return;
      if (opened.value.kind === 'shop') shops.push({ id: record.id, visibility: record.visibility, payload: opened.value.payload, updatedAt: record.updatedAt, handle: opened.handle, record });
      else if (opened.value.kind === 'shop_secret' && !secrets.has(opened.value.payload.shopId)) {
        secrets.set(opened.value.payload.shopId, { id: record.id, payload: opened.value.payload, handle: opened.handle });
      }
    }),
  );
  return shops.map((shop) => ({ ...shop, secret: secrets.get(shop.id) ?? null })).sort((a, b) => a.payload.name.localeCompare(b.payload.name));
}

export { fetchWikiRecipients as fetchShopRecipients };
export type ShopRecipients = WikiRecipients;

export interface SaveShopInput {
  campaignId: string;
  /** Id of a new shop */
  id: string;
  payload: ShopPayload;
  visibility: ShopVisibility;
  cash: number | null;
  notes: string;
  /** Default stock (phase H2) */
  baseStock: BaseStockLine[];
  previous: OpenShop | null;
}

/** Stores the shop row and its secret row; logs when a merchant moved. Returns the shop id. */
export async function saveShop(input: SaveShopInput, recipients: ShopRecipients, keys: CampaignKeys, identity: Identity): Promise<string> {
  const { campaignId, previous } = input;
  const id = previous?.id ?? input.id;
  const payload: ShopPayload = { ...input.payload };
  if (input.visibility !== 'selected') delete payload.audience;
  let visibility: CampaignContentVisibility = input.visibility;
  let shopRecipients: ReturnType<typeof audiencePlan>['recipients'] | undefined;
  if (input.visibility === 'selected') {
    const target = audiencePlan(payload.audience ?? 'gm', recipients, previous?.record ?? null);
    visibility = target.visibility;
    if (target.visibility === 'selected' && (target.stale || previous?.visibility !== 'selected')) shopRecipients = target.recipients;
  }
  await saveWithRetry(() =>
    saveCampaignContent(
      { campaignId, kind: 'shop', visibility, payload, ...(previous ? { previous: previous.handle } : { id }), ...(shopRecipients ? { recipients: shopRecipients } : {}) },
      keys,
      identity,
    ),
  );

  const base = previous?.secret?.payload ?? emptyShopSecret(id);
  const { baseStock: _old, ...rest } = base;
  const secret: ShopSecretPayload = { ...rest, cash: input.cash, notes: input.notes.trim(), ...(input.baseStock.length > 0 ? { baseStock: input.baseStock } : {}) };
  if (previous?.secret) {
    if (JSON.stringify(previous.secret.payload) !== JSON.stringify(secret)) {
      const handle = previous.secret.handle;
      await saveWithRetry(() => saveCampaignContent({ campaignId, kind: 'shop_secret', visibility: 'gm', payload: secret, previous: handle }, keys, identity));
    }
  } else {
    await saveWithRetry(() => saveCampaignContent({ campaignId, kind: 'shop_secret', visibility: 'gm', payload: secret, id: uuidV7() }, keys, identity));
  }

  if (previous && previous.payload.worldId !== payload.worldId && payload.worldId) await logShopEvent(campaignId, id, 'shop.moved', null);
  return id;
}

async function logShopEvent(campaignId: string, shopId: string, event: 'shop.moved' | 'shop.undone', characterId: string | null): Promise<void> {
  // The shop is saved; a missing log entry is not worth failing for
  try {
    const response = await fetch(`/api/campaigns/${campaignId}/shop-event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ shopId, event, characterId }),
    });
    if (!response.ok) console.error('[shops] Logging failed:', response.status);
  } catch (err) {
    console.error('[shops] Logging failed:', err);
  }
}

export async function deleteShop(campaignId: string, shop: OpenShop): Promise<void> {
  if (shop.secret) await deleteCampaignContent(campaignId, shop.secret.id);
  await deleteCampaignContent(campaignId, shop.id);
}

/**
 * Applies a change to the newest shop and secret rows and stores what
 * changed; reloads and tries again when another DM browser saved in between.
 */
export async function updateShop(
  campaignId: string,
  shopId: string,
  change: (shop: ShopPayload, secret: ShopSecretPayload) => { shop: ShopPayload; secret: ShopSecretPayload },
  keys: CampaignKeys,
  identity: Identity,
): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    const current = (await loadShops(campaignId, keys, identity)).find((shop) => shop.id === shopId);
    if (!current) return;
    const secret = current.secret?.payload ?? emptyShopSecret(shopId);
    const next = change(current.payload, secret);
    try {
      if (JSON.stringify(next.shop) !== JSON.stringify(current.payload)) {
        await saveWithRetry(() => saveCampaignContent({ campaignId, kind: 'shop', visibility: current.visibility, payload: next.shop, previous: current.handle }, keys, identity));
      }
      if (JSON.stringify(next.secret) !== JSON.stringify(secret)) {
        const handle = current.secret?.handle;
        await saveWithRetry(() =>
          saveCampaignContent({ campaignId, kind: 'shop_secret', visibility: 'gm', payload: next.secret, ...(handle ? { previous: handle } : { id: uuidV7() }) }, keys, identity),
        );
      }
      return;
    } catch (err) {
      if (attempt >= 2 || !(err instanceof ContentRequestError) || err.status !== 409) throw err;
    }
  }
}

/** DM roles: brings shops with an audience in line with the current parties. Returns how many rows were stored. */
export async function reconcileShopAudiences(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<number> {
  const records = await fetchCampaignContent(campaignId, ['shop']);
  if (!records.some((record) => record.visibility === 'selected' || record.rekeyRequired)) return 0;
  const [shops, recipients] = await Promise.all([loadShops(campaignId, keys, identity), fetchWikiRecipients(campaignId, identity)]);
  let stored = 0;
  for (const shop of shops) {
    if (!shop.payload.audience) continue;
    const target = audiencePlan(shop.payload.audience, recipients, shop.record);
    if (!target.stale) continue;
    await saveWithRetry(() =>
      saveCampaignContent(
        { campaignId, kind: 'shop', visibility: target.visibility, payload: shop.payload, previous: shop.handle, rekey: true, ...(target.visibility === 'selected' ? { recipients: target.recipients } : {}) },
        keys,
        identity,
      ),
    );
    stored++;
  }
  return stored;
}

/** Shops at a world node or a node inside it */
export function shopsAt(shops: readonly OpenShop[], worldId: string, inside: ReadonlySet<string> = new Set()): OpenShop[] {
  return shops.filter((shop) => shop.payload.worldId !== null && (shop.payload.worldId === worldId || inside.has(shop.payload.worldId)));
}

/** Names of the shops the reader can open (campaign log) */
export async function loadShopNames(campaignId: string, identity: Identity): Promise<Map<string, string>> {
  const keys = await ensureCampaignKeys(campaignId, identity);
  return new Map((await loadShops(campaignId, keys, identity)).map((shop) => [shop.id, shop.payload.name]));
}

/** The shop page, or one shop on it */
export const shopsPath = (campaignPublicId: string, shopId?: string | null): string => `${campaignPath(campaignPublicId)}/shops${shopId ? `?shop=${shopId}` : ''}`;

/** Copper value of a purse in the standard currency; null when it holds other coins */
export function standardValue(coins: Purse, book: CurrencyBook): number | null {
  const currency = currencyOf(book, STANDARD_CURRENCY);
  if (!currency) return null;
  for (const key of Object.keys(coins)) if (splitCoinKey(key)?.currencyId !== STANDARD_CURRENCY) return null;
  return purseValue(coins, currency);
}

// ---------------------------------------------------------------------------
// Customer side
// ---------------------------------------------------------------------------

/** The customer sends an order with the coins and items it moves; returns the distribution id */
export async function requestShopTrade(
  campaignId: string,
  keys: CampaignKeys,
  identity: Identity,
  shopId: string,
  characterId: string,
  order: ShopOrder,
  priced: Pick<PricedOrder, 'bought' | 'sold'>,
  coins: Purse,
): Promise<string | null> {
  return recordShopRequest(campaignId, keys, identity, shopId, {
    id: uuidV7(),
    characterId,
    coins,
    items: orderItems(priced),
    reason: '',
    kind: 'shop',
    shop: { id: shopId, order },
  });
}

/** Open requests of a character by shop id */
export function openRequestsOf(entries: readonly OpenedEntry[], characterId: string, book: CurrencyBook): Map<string, OpenedEntry> {
  const result = new Map<string, OpenedEntry>();
  for (const opened of openShopRequests(entries, book)) {
    if (opened.entry.characterId === characterId && opened.change.shop) result.set(opened.change.shop.id, opened);
  }
  return result;
}

// ---------------------------------------------------------------------------
// Automatic booking (DM browsers)
// ---------------------------------------------------------------------------

/** Item prices and categories for the booking: SRD from the API, campaign items from the library */
export async function itemInfoResolver(campaignId: string, keys: CampaignKeys, identity: Identity, refs: readonly string[]): Promise<(ref: string) => ItemInfo | null> {
  const infos = new Map<string, ItemInfo | null>();
  const srd = [...new Set(refs.filter((ref) => ref.startsWith('srd:item:')))];
  const campaign = refs.some((ref) => ref.startsWith('campaign:'));
  await Promise.all(
    srd.map(async (ref) => {
      const slug = ref.slice('srd:item:'.length);
      const response = await fetch(`/api/srd/item/${encodeURIComponent(slug)}`, { headers: { Accept: 'application/json' } }).catch(() => null);
      if (!response?.ok) return infos.set(ref, null);
      const body = (await response.json().catch(() => null)) as { entry?: { data?: ItemData } } | null;
      infos.set(ref, body?.entry?.data ? itemInfoOf(body.entry.data) : null);
    }),
  );
  if (campaign) {
    const library = await loadCampaignLibrary(campaignId, keys, identity).catch(() => null);
    for (const entry of library?.entries ?? []) {
      if (entry.kind === 'item') infos.set(`campaign:${entry.id}`, itemInfoOf(entry.payload.data as ItemData));
    }
  }
  return (ref: string) => {
    if (ref.startsWith('campaign:')) return infos.get(ref.split('@')[0]) ?? null;
    return infos.get(ref) ?? null;
  };
}

export interface BookingResult {
  booked: number;
  declined: number;
}

/**
 * Checks and books every open shop request the DM can open. Runs in every
 * open DM browser; when two run at once, the server lets only one decide a
 * request and the other skips it.
 */
export async function processShopRequests(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<BookingResult> {
  const result: BookingResult = { booked: 0, declined: 0 };
  if (!keys.dmKeypair) return result;
  const response = await fetchPendingInventory(campaignId);
  if (!response.entries.some((entry) => entry.shopId)) return result;
  const [book, opened] = await Promise.all([
    loadCurrencyBook(campaignId, keys, identity)
      .then((loaded) => loaded.book)
      .catch(() => defaultCurrencyBook()),
    openInventory(campaignId, response, { kind: 'dm', keys }),
  ]);
  const requests = openShopRequests(opened.entries, book).sort((a, b) => a.entry.createdAt.localeCompare(b.entry.createdAt));
  // Entries that can't be opened or don't parse as shop requests are declined, so they don't wait forever
  const broken = response.entries.filter((entry) => entry.shopId && entry.distributionId && !requests.some((request) => request.entry.id === entry.id));
  for (const entry of broken) {
    await decideShopRequest(campaignId, entry.distributionId!, 'declined').catch(() => undefined);
    result.declined++;
  }
  if (requests.length === 0) return result;

  const [memberships, settings] = await Promise.all([
    fetchMemberships(campaignId).catch(() => []),
    loadConditionSettings(campaignId, keys, identity)
      .then((loaded) => loaded.settings)
      .catch(() => null),
  ]);
  const stages = activeStages(settings);
  const refs = requests.flatMap((request) => [...request.change.items.flatMap((item) => ('ref' in item ? [item.ref] : [])), ...(request.change.shop?.order.sell.map((line) => line.ref) ?? [])]);
  const shopsBefore = await loadShops(campaignId, keys, identity);
  const infoOf = await itemInfoResolver(campaignId, keys, identity, [...refs, ...shopsBefore.flatMap((shop) => shop.payload.stock.map((line) => line.ref))]);

  for (const request of requests) {
    const trade = request.change.shop!;
    const distributionId = request.entry.distributionId!;
    const characterId = request.entry.characterId!;
    const customer: Customer = { characterId, partyIds: partiesOf(characterId, memberships, true) };
    // Fresh rows for every request: an earlier booking changed stock and cash
    const shop = (await loadShops(campaignId, keys, identity)).find((item) => item.id === trade.id && item.id === request.entry.shopId);
    const priced: PricedOrder | null = shop
      ? checkTrade(shop.payload, shop.secret?.payload ?? emptyShopSecret(shop.id), trade.order, { items: request.change.items, coinValue: standardValue(request.change.coins, book) }, infoOf, customer, stages)
      : null;
    const declined = !priced || priced.problems.length > 0;
    try {
      await decideShopRequest(campaignId, distributionId, declined ? 'declined' : 'applied');
    } catch {
      // Another DM browser decided it, or the player withdrew it
      continue;
    }
    if (!shop || !priced) {
      result.declined++;
      continue;
    }
    const event: ShopEvent = {
      id: distributionId,
      at: new Date().toISOString(),
      characterId,
      status: declined ? 'declined' : 'booked',
      bought: priced.bought,
      sold: priced.sold,
      total: priced.total,
      ...(declined ? { reason: priced.problems[0] } : {}),
    };
    await updateShop(
      campaignId,
      shop.id,
      (current, secret) =>
        declined
          ? { shop: current, secret: addJournalEvent(secret, event) }
          : { shop: bookStock(current, priced.bought), secret: addJournalEvent({ ...secret, cash: bookCash(secret.cash, priced.total) }, event) },
      keys,
      identity,
    );
    if (declined) result.declined++;
    else result.booked++;
  }
  return result;
}

// ---------------------------------------------------------------------------
// Undo (DM roles)
// ---------------------------------------------------------------------------

export interface UndoPreview {
  /** The request as it was booked */
  change: InventoryChange;
  /** Items the character no longer has (by the ledger) */
  missingItems: { ref: string; quantity: number; condition?: string }[];
  /** Whether the character lacks the coins to give back a sale */
  missingCoins: boolean;
}

/** Loads the booked request of a journal event and checks whether the character still has what goes back */
export async function previewUndo(campaignId: string, keys: CampaignKeys, identity: Identity, characterId: string, event: ShopEvent): Promise<UndoPreview | null> {
  const response = await fetchInventory(campaignId, [characterId]);
  const { entries } = await openInventory(campaignId, response, { kind: 'dm', keys });
  const booked = entries.find((opened) => opened.entry.distributionId === event.id && opened.entry.status === 'applied' && opened.change.kind === 'shop');
  if (!booked) return null;
  const book = await loadCurrencyBook(campaignId, keys, identity)
    .then((loaded) => loaded.book)
    .catch(() => defaultCurrencyBook());
  // The ledger alone (without the starting equipment): bought items came through it
  const holdings = applyInventoryChanges({ items: [], coins: 0 }, countingChanges(entries, characterId, book), book);
  const missingItems = booked.change.items
    .filter((item): item is { ref: string; quantity: number; condition?: string } => 'ref' in item && item.quantity > 0)
    .flatMap((item) => {
      const held = holdings.items.filter((line) => 'ref' in line && line.ref === item.ref && (line.condition ?? '') === (item.condition ?? '')).reduce((sum, line) => sum + line.quantity, 0);
      return held < item.quantity ? [{ ...item, quantity: item.quantity - held }] : [];
    });
  const received = standardValue(Object.fromEntries(Object.entries(booked.change.coins).filter(([, count]) => count > 0)), book) ?? 0;
  const heldValue = standardValue(Object.fromEntries(Object.entries(holdings.coins).filter(([key]) => splitCoinKey(key)?.currencyId === STANDARD_CURRENCY)), book) ?? 0;
  return { change: booked.change, missingItems, missingCoins: event.total < 0 && heldValue < received };
}

/**
 * Undoes a booked trade: a DM entry with the request's coins and items
 * inverted (`moneyOnly`: coins only, the goods stay), stock and cash back,
 * the journal event marked undone and a log entry.
 */
export async function undoShopTrade(campaignId: string, shopId: string, event: ShopEvent, preview: UndoPreview, moneyOnly: boolean, keys: CampaignKeys, identity: Identity): Promise<void> {
  const response = await fetchInventory(campaignId, [event.characterId]);
  const inverse = (coins: Purse): Purse => Object.fromEntries(Object.entries(coins).map(([key, count]) => [key, -count]));
  await recordInventoryChanges(
    campaignId,
    keys,
    identity,
    response,
    [
      {
        id: uuidV7(),
        characterId: event.characterId,
        coins: inverse(preview.change.coins),
        items: moneyOnly ? [] : preview.change.items.map((item) => ({ ...item, quantity: -item.quantity })),
        reason: '',
      },
    ],
    null,
  );
  await updateShop(
    campaignId,
    shopId,
    (shop, secret) => ({
      shop: moneyOnly ? shop : bookStock(shop, event.bought, -1),
      secret: addJournalEvent({ ...secret, cash: bookCash(secret.cash, event.total, -1) }, { ...event, status: 'undone' }),
    }),
    keys,
    identity,
  );
  await logShopEvent(campaignId, shopId, 'shop.undone', event.characterId);
}

/**
 * Restock (phase H2): fills the stock up to the default stock in one save.
 * Returns how many stock lines changed (0: nothing to do).
 */
export async function restockFromBase(campaignId: string, shopId: string, keys: CampaignKeys, identity: Identity): Promise<number> {
  let changed = 0;
  await updateShop(
    campaignId,
    shopId,
    (shop, secret) => {
      const result = restockShop(shop, secret.baseStock ?? [], uuidV7);
      changed = result.changed;
      return { shop: result.shop, secret };
    },
    keys,
    identity,
  );
  return changed;
}

/** DM roles: empties a shop (stock and cash) and returns what it held (question 17) */
export async function plunderFromShop(campaignId: string, shopId: string, keys: CampaignKeys, identity: Identity): Promise<Pick<ReturnType<typeof plunderShop>, 'items' | 'coins'>> {
  let taken: Pick<ReturnType<typeof plunderShop>, 'items' | 'coins'> = { items: [], coins: {} };
  await updateShop(
    campaignId,
    shopId,
    (shop, secret) => {
      const result = plunderShop(shop, secret);
      taken = { items: result.items, coins: result.coins };
      return { shop: result.shop, secret: result.secret };
    },
    keys,
    identity,
  );
  return taken;
}
