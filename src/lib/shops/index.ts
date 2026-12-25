/**
 * Loading and saving shops (phase H), the automatic booking of shop requests
 * and undoing trades.
 *
 * - A shop is campaign content of kind 'shop' for all members, DM roles
 *   (hidden) or an audience of parties and characters; its cash, notes and
 *   journal are a 'shop_secret' row (DM key). Audiences follow party changes
 *   through `reconcileShopAudiences`, which `AudienceAutomat` runs on the
 *   campaign pages of DM roles.
 * - A place or merchant only DM roles read stands in the secret row, never in
 *   the shop (links.ts); `reconcileShopLinks` follows places that are hidden
 *   or opened up.
 * - Customers send a pending ledger entry of kind 'shop' with their order.
 *   Every open DM browser runs `processShopRequests`: it prices the order
 *   with the current shop, books it (stock, cash, journal) or declines it.
 *   Without a DM online the request waits.
 * - Undo writes a counter entry of a DM role (the exact coins and items of
 *   the request, inverted) and restores stock and cash.
 */
import { apiFetch } from '../api/request';
import { keepAiMark } from '../campaignContent/aiMark';
import type { Identity } from '../crypto/identity';
import { ensureCampaignKeys, type CampaignKeys } from '../campaign/keys';
import { campaignPath } from '../campaign/invites';
import { uuidV7 } from '../crypto/campaignContent';
import { ContentRequestError, deleteCampaignContent, fetchCampaignContent, fetchContentOutline, openCampaignContent, requestContentOutline, saveCampaignContent, type ContentHandle } from '../campaignContent/client';
import { SHOP_CONTENT } from './kinds';
import { loadCampaignLibrary, saveWithRetry } from '../campaignContent/library';
import type { ContentRecord } from '../campaignContent/wire';
import type { CampaignContentVisibility } from '../../types/database.types';
import { audiencePlan, fetchWikiRecipients, mayHaveAudience, type WikiRecipients } from '../wiki/store';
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
import { applyInventoryChanges, holdingsCover, type InventoryChange } from '../campaign/inventory';
import { activeStages, type ConditionSettings, type ConditionStage } from '../items/conditions';
import { defaultConditionOf } from '../items/carried';
import { fetchCampaignRecords } from '../characters/client';
import type { CampaignCharacterRecord } from '../characters/wire';
import { loadCharacterSheets } from '../encounters/initiative';
import type { ContentSource } from '../rules/srd521/content';
import type { CharacterSheet } from '../rules/srd521/types';
import { loadWizardSources } from '../srd/wizardSources';
import { loadConditionSettings } from '../items/conditionStore';
import { parseContentData } from '../srd/schema';
import { fetchSrdEntry } from '../srd/client';
import { addJournalEvent, emptyShopSecret, splitAdjustmentNotes, type BaseStockLine, type DeclineReason, type RepairRecord, type ShopEvent, type ShopPayload, type ShopSecretPayload } from './shop';
import { bookCash, bookStock, checkTrade, restockShop, plunderShop, itemInfoOf, orderItems, repairTargets, smithOutcome, type Customer, type ItemInfo, type PricedOrder, type ShopOrder } from './order';
import { hiddenLinksOf, keptShopLinks, linksOfShop, mergeShopLinks, NO_SHOP_LINKS, sameShopLinks, SHOP_LINK_FIELDS, splitShopLinks, storedShop, withHiddenLinks, withShopLinks, type ShopLinks, type SplitShopLinks } from './links';
import { contentVisibility } from '../world';
import { stillNamed, type OnHiding, type VisibilityOf } from '../world/links';
import { compareLabels } from '../ui/collate';

export type ShopVisibility = Extract<CampaignContentVisibility, 'party' | 'gm' | 'selected'>;

export interface OpenShop {
  id: string;
  visibility: CampaignContentVisibility;
  /** With the hidden place and merchant, for readers who have them (DM roles) */
  payload: ShopPayload;
  /** The links as the shop itself names them */
  stored?: ShopLinks;
  updatedAt: string;
  handle: ContentHandle;
  record: ContentRecord;
  /** DM roles: cash, notes and journal */
  secret: { id: string; payload: ShopSecretPayload; handle: ContentHandle } | null;
}

export const loadShops = async (campaignId: string, keys: CampaignKeys, identity: Identity): Promise<OpenShop[]> => (await openShops(campaignId, keys, identity)).shops;

/** `closedIds`: rows for DM roles these keys don't open; `known`: every row that was loaded */
async function openShops(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<{ shops: OpenShop[]; closedIds: Set<string>; known: Set<string> }> {
  const records = await fetchCampaignContent(campaignId, ['shop', 'shop_secret']);
  const shops: Omit<OpenShop, 'secret'>[] = [];
  const secrets = new Map<string, NonNullable<OpenShop['secret']>>();
  const closedIds = new Set<string>();
  await Promise.all(
    records.map(async (record) => {
      const opened = await openCampaignContent(SHOP_CONTENT, record, keys, identity).catch(() => null);
      if (!opened?.ok) {
        if (record.kind === 'shop_secret' && (!opened || opened.reason === 'no-key')) closedIds.add(record.id);
        return;
      }
      if (opened.value.kind === 'shop') shops.push({ id: record.id, visibility: record.visibility, payload: opened.value.payload, stored: linksOfShop(opened.value.payload), updatedAt: record.updatedAt, handle: opened.handle, record });
      else if (opened.value.kind === 'shop_secret') {
        if (!secrets.has(opened.value.payload.shopId)) secrets.set(opened.value.payload.shopId, { id: record.id, payload: opened.value.payload, handle: opened.handle });
      }
    }),
  );
  const whole = shops
    .map((shop) => {
      const secret = secrets.get(shop.id) ?? null;
      return { ...shop, payload: mergeShopLinks(shop.payload, hiddenLinksOf(secret?.payload)), secret };
    })
    .sort((a, b) => compareLabels(a.payload.name, b.payload.name));
  return { shops: whole, closedIds, known: new Set(records.map((record) => record.id)) };
}

/** The server said no, so nothing was stored; after a lost answer nobody knows */
const refused = (err: unknown): boolean => err instanceof ContentRequestError && err.status >= 400 && err.status < 500;

interface StoreShopInput {
  campaignId: string;
  id: string;
  /** The shop as loaded; null for a new one */
  current: OpenShop | null;
  /** With every link, hidden or not */
  payload: ShopPayload;
  secret: ShopSecretPayload;
  split: SplitShopLinks;
  /** How the shop row is stored; undefined leaves the row alone when nothing in it changes */
  row?: { visibility: CampaignContentVisibility; recipients?: ReturnType<typeof audiencePlan>['recipients'] };
}

/**
 * Stores a shop and its secret row in an order in which no interruption loses
 * a link: the secret row holds a link before the shop stops naming it, and
 * lets go of it only after the shop names it again. Only the links go ahead;
 * stock, cash and journal keep their order, so a refused save books nothing.
 */
async function storeShop({ campaignId, id, current, payload, secret, split, row }: StoreShopInput, keys: CampaignKeys, identity: Identity): Promise<void> {
  const saveSecret = (content: ShopSecretPayload, handle: ContentHandle | undefined) =>
    saveWithRetry(() => saveCampaignContent(SHOP_CONTENT, { campaignId, kind: 'shop_secret', visibility: 'gm', payload: content, ...(handle ? { previous: handle } : { id: uuidV7() }) }, keys, identity));
  const before = current?.secret?.payload ?? emptyShopSecret(id);
  let held = before;
  let handle = current?.secret?.handle;
  const wasHidden = hiddenLinksOf(before);
  const during: ShopLinks = { worldId: split.hidden.worldId ?? wasHidden.worldId, merchantId: split.hidden.merchantId ?? wasHidden.merchantId };
  const leaving = stillNamed(SHOP_LINK_FIELDS, split.hidden, current?.stored);
  if (current && (leaving || !sameShopLinks(during, wasHidden))) {
    held = withHiddenLinks(before, during);
    handle = await saveSecret(held, handle);
  }

  const stored = withShopLinks(payload, split.open);
  // The shop is stored first also when it names the link already: another browser that is still hiding it is refused then
  const clearing = !sameShopLinks(during, split.hidden);
  if (row || !current || clearing || JSON.stringify(stored) !== JSON.stringify(storedShop(current))) {
    try {
      await saveWithRetry(() =>
        saveCampaignContent(
          SHOP_CONTENT,
          { campaignId, kind: 'shop', visibility: row?.visibility ?? current?.visibility ?? 'gm', payload: stored, ...(current ? { previous: current.handle } : { id }), ...(row?.recipients ? { recipients: row.recipients } : {}) },
          keys,
          identity,
        ),
      );
    } catch (err) {
      // Somebody else changed the shop: what it says now must not meet the links meant for ours
      if (held !== before && refused(err)) await saveSecret(before, handle).catch((undoErr: unknown) => console.error('[shops] Taking hidden links back failed:', undoErr instanceof ContentRequestError ? undoErr.status : 'unknown'));
      throw err;
    }
  }

  const next = withHiddenLinks(secret, split.hidden);
  if ((!current?.secret && row) || JSON.stringify(next) !== JSON.stringify(held)) await saveSecret(next, handle);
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
  // Reasons of price adjustments are DM notes: only the secret row keeps them
  const split = splitAdjustmentNotes(input.payload.adjustments);
  const payload: ShopPayload = keepAiMark({ ...input.payload, adjustments: split.adjustments }, previous?.payload);
  if (input.visibility !== 'selected') delete payload.audience;
  let visibility: CampaignContentVisibility = input.visibility;
  let shopRecipients: ReturnType<typeof audiencePlan>['recipients'] | undefined;
  if (input.visibility === 'selected') {
    const target = audiencePlan(payload.audience ?? 'gm', recipients, previous?.record ?? null);
    visibility = target.visibility;
    if (target.visibility === 'selected' && (target.stale || previous?.visibility !== 'selected')) shopRecipients = target.recipients;
  }
  const base = previous?.secret?.payload ?? emptyShopSecret(id);
  const { baseStock: _old, adjustmentNotes: _oldNotes, ...rest } = base;
  const secret: ShopSecretPayload = {
    ...rest,
    cash: input.cash,
    notes: input.notes.trim(),
    ...(input.baseStock.length > 0 ? { baseStock: input.baseStock } : {}),
    ...(Object.keys(split.notes).length > 0 ? { adjustmentNotes: split.notes } : {}),
  };
  const links = linksOfShop(payload);
  const visible = sameShopLinks(links, NO_SHOP_LINKS) ? null : await contentVisibility(campaignId);
  const placed = splitShopLinks(links, previous?.stored ?? null, (linked) => visible?.get(linked));
  await storeShop({ campaignId, id, current: previous, payload, secret, split: placed, row: { visibility, ...(shopRecipients ? { recipients: shopRecipients } : {}) } }, keys, identity);

  if (previous && previous.payload.worldId !== payload.worldId && payload.worldId) await logShopEvent(campaignId, id, 'shop.moved', null);
  return id;
}

async function logShopEvent(campaignId: string, shopId: string, event: 'shop.moved' | 'shop.undone', characterId: string | null): Promise<void> {
  // The shop is saved; a missing log entry is not worth failing for
  try {
    const response = await apiFetch(`/api/campaigns/${campaignId}/shop-event`, {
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
    const links = linksOfShop(next.shop);
    const stored = current.stored ?? linksOfShop(current.payload);
    const visible = sameShopLinks(links, linksOfShop(current.payload)) ? null : await contentVisibility(campaignId);
    try {
      await storeShop({ campaignId, id: shopId, current, payload: next.shop, secret: next.secret, split: visible ? splitShopLinks(links, stored, (id) => visible.get(id)) : keptShopLinks(links, stored) }, keys, identity);
      return;
    } catch (err) {
      if (attempt >= 2 || !(err instanceof ContentRequestError) || err.status !== 409) throw err;
    }
  }
}

/** DM roles: brings shops with an audience in line with the current parties. Returns how many rows were stored. */
export async function reconcileShopAudiences(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<number> {
  if (!(await fetchContentOutline(campaignId)).some((row) => row.kind === 'shop' && mayHaveAudience(row))) return 0;
  const [shops, recipients] = await Promise.all([loadShops(campaignId, keys, identity), fetchWikiRecipients(campaignId, identity)]);
  let stored = 0;
  for (const shop of shops) {
    if (!shop.payload.audience) continue;
    const target = audiencePlan(shop.payload.audience, recipients, shop.record);
    if (!target.stale) continue;
    await saveWithRetry(() =>
      saveCampaignContent(
        SHOP_CONTENT,
        { campaignId, kind: 'shop', visibility: target.visibility, payload: storedShop(shop), previous: shop.handle, rekey: true, ...(target.visibility === 'selected' ? { recipients: target.recipients } : {}) },
        keys,
        identity,
      ),
    );
    stored++;
  }
  return stored;
}

/** Another DM browser may have stored the shop meanwhile; the next try reads it anew */
const LINK_TRIES = 3;

/**
 * DM roles: moves links to a place or merchant that became hidden out of the
 * shops, and back once it is opened up; also brings shops in line that were
 * stored before. Touches no other shop. Returns the names of shops that still
 * name something hidden because it could not be stored.
 */
export async function reconcileShopLinks(campaignId: string, keys: CampaignKeys, identity: Identity, onHiding?: OnHiding): Promise<{ stored: number; failed: string[] }> {
  const run = { stored: 0, failed: [] as string[] };
  const outline = await fetchContentOutline(campaignId);
  if (!outline.some((row) => row.kind === 'shop')) return run;
  const misplaced = (shops: readonly OpenShop[], visibilityOf: VisibilityOf) =>
    shops.flatMap((shop) => {
      if (!shop.stored) return [];
      const split = splitShopLinks(linksOfShop(shop.payload), shop.stored, visibilityOf);
      return sameShopLinks(split.open, shop.stored) && sameShopLinks(split.hidden, hiddenLinksOf(shop.secret?.payload)) ? [] : [{ shop, split }];
    });
  const known = new Map(outline.map((row) => [row.id, row.visibility]));
  for (let left = LINK_TRIES; left > 0; left--) {
    const { shops, closedIds, known: loaded } = await openShops(campaignId, keys, identity);
    if (left === LINK_TRIES && misplaced(shops, (id) => known.get(id)).length === 0) return run;
    // The shared outline may be a minute old; before anything is written, ask again
    const rows = await requestContentOutline(campaignId);
    const fresh = new Map(rows.map((row) => [row.id, row.visibility]));
    // The secret row of this shop may be one this page can't read: it must not get a second one beside it
    const closed = rows.some((row) => row.kind === 'shop_secret' && (closedIds.has(row.id) || !loaded.has(row.id)));
    run.failed = [];
    const wrong = misplaced(shops, (id) => fresh.get(id));
    onHiding?.(wrong.flatMap(({ shop, split }) => (shop.visibility !== 'gm' && stillNamed(SHOP_LINK_FIELDS, split.hidden, shop.stored) ? [shop.payload.name] : [])));
    for (const { shop, split } of wrong) {
      try {
        if (closed && !shop.secret) throw new Error('row-not-readable');
        await storeShop({ campaignId, id: shop.id, current: shop, payload: shop.payload, secret: shop.secret?.payload ?? emptyShopSecret(shop.id), split }, keys, identity);
        run.stored++;
      } catch (err) {
        // One shop never keeps the others from being brought in line
        console.error('[shops] Bringing the links of a shop in line failed:', err instanceof ContentRequestError ? err.status : 'unknown');
        run.failed.push(shop.payload.name);
      }
    }
    if (run.failed.length === 0) break;
  }
  return run;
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
  priced: Pick<PricedOrder, 'bought' | 'sold' | 'repaired'>,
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
      const entry = await fetchSrdEntry('item', slug).catch(() => null);
      const data = entry ? parseContentData('item', entry.data) : null;
      infos.set(ref, data ? itemInfoOf(data, ref) : null);
    }),
  );
  if (campaign) {
    const library = await loadCampaignLibrary(campaignId, keys, identity).catch(() => null);
    for (const entry of library?.entries ?? []) {
      const data = entry.kind === 'item' ? parseContentData('item', entry.payload.data) : null;
      if (data) infos.set(`campaign:${entry.id}`, itemInfoOf(data, `campaign:${entry.id}`));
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
 * Haggled orders wait for a DM decision: the haggling roll comes from the
 * customer's browser and can't be checked by the automat (audit WP-05,
 * F-A9b-2). So do repairs at a smith whose outcome a DM role decides (Q3).
 */
export const needsDmDecision = (request: OpenedEntry, shop?: Pick<ShopPayload, 'smith'> | null): boolean =>
  Object.keys(request.change.shop?.order.haggle ?? {}).length > 0 || ((request.change.shop?.order.repair?.length ?? 0) > 0 && shop?.smith?.mode === 'dm');

/** What booking needs besides the request; the customer's starting equipment is loaded only when needed */
interface BookingContext {
  book: CurrencyBook;
  stages: readonly ConditionStage[];
  defaultCondition: string | null;
  conditions: ConditionSettings | null;
  memberships: Awaited<ReturnType<typeof fetchMemberships>>;
  infoOf: (ref: string) => ItemInfo | null;
  /** Starting equipment of a character; null when its sheet can't be derived here (NPCs, unreadable sheets) */
  base: (characterId: string) => Promise<CharacterSheet['equipment'] | null>;
}

async function bookingContext(campaignId: string, keys: CampaignKeys, identity: Identity, requests: readonly OpenedEntry[]): Promise<BookingContext> {
  const [book, memberships, settings] = await Promise.all([
    loadCurrencyBook(campaignId, keys, identity)
      .then((loaded) => loaded.book)
      .catch(() => defaultCurrencyBook()),
    fetchMemberships(campaignId).catch(() => []),
    loadConditionSettings(campaignId, keys, identity)
      .then((loaded) => loaded.settings)
      .catch(() => null),
  ]);
  const refs = requests.flatMap((request) => [...request.change.items.flatMap((item) => ('ref' in item ? [item.ref] : [])), ...(request.change.shop?.order.sell.map((line) => line.ref) ?? [])]);
  const shops = await loadShops(campaignId, keys, identity);
  const infoOf = await itemInfoResolver(campaignId, keys, identity, [...refs, ...shops.flatMap((shop) => shop.payload.stock.map((line) => line.ref))]);
  let sheets: Promise<{ records: CampaignCharacterRecord[]; sources: ContentSource[] }> | null = null;
  const bases = new Map<string, Promise<CharacterSheet['equipment'] | null>>();
  const base = (characterId: string) => {
    if (!bases.has(characterId)) {
      sheets ??= Promise.all([fetchCampaignRecords(campaignId), loadWizardSources()]).then(([records, sources]) => ({ records, sources }));
      bases.set(
        characterId,
        sheets
          .then(async ({ records, sources }) => {
            const record = records.find((item) => item.id === characterId);
            if (!record) return null;
            const derived = await loadCharacterSheets({ campaignId, keys, identity, sources, own: [], shared: [record] });
            return derived.get(characterId)?.sheet.equipment ?? null;
          })
          .catch((err: unknown) => {
            console.error('[shops] Deriving the starting equipment failed:', err);
            return null;
          }),
      );
    }
    return bases.get(characterId)!;
  };
  return { book, stages: activeStages(settings), defaultCondition: defaultConditionOf(settings), conditions: settings, memberships, infoOf, base };
}

/** Whether the customer holds what the request pays and sells; null when its starting equipment can't be derived here */
async function customerHolds(campaignId: string, keys: CampaignKeys, context: BookingContext, request: OpenedEntry): Promise<boolean | null> {
  const characterId = request.entry.characterId!;
  const base = await context.base(characterId);
  if (!base) return null;
  const { entries } = await openInventory(campaignId, await fetchInventory(campaignId, [characterId]), { kind: 'dm', keys });
  const holdings = applyInventoryChanges(base, countingChanges(entries, characterId, context.book, context.conditions), context.book, context.defaultCondition);
  return holdingsCover(holdings, request.change, context.defaultCondition);
}

/**
 * Prices, checks and decides one request, then books stock, cash and the
 * journal. `decision` 'auto' and 'approve' book what passes every check;
 * 'decline' is a DM role saying no. 'auto' leaves a request whose holdings
 * can't be checked waiting for a DM role ('waiting'); 'approve' books it on
 * the DM's word. Null when another browser decided it first.
 */
async function bookRequest(
  campaignId: string,
  keys: CampaignKeys,
  identity: Identity,
  context: BookingContext,
  request: OpenedEntry,
  decision: 'auto' | 'approve' | 'decline',
  random: () => number,
  /** Stage each repair reaches, by line, when a DM role decides it */
  results: readonly string[] = [],
): Promise<'booked' | 'declined' | 'waiting' | null> {
  const trade = request.change.shop!;
  const distributionId = request.entry.distributionId!;
  const characterId = request.entry.characterId!;
  const customer: Customer = { characterId, partyIds: partiesOf(characterId, context.memberships, true) };
  // Fresh rows for every request: an earlier booking changed stock and cash
  const shop = (await loadShops(campaignId, keys, identity)).find((item) => item.id === trade.id && item.id === request.entry.shopId);
  const priced: PricedOrder | null = shop
    ? checkTrade(shop.payload, shop.secret?.payload ?? emptyShopSecret(shop.id), trade.order, { items: request.change.items, coinValue: standardValue(request.change.coins, context.book) }, context.infoOf, customer, context.stages)
    : null;
  const problems: DeclineReason[] = decision === 'decline' ? ['dm-declined'] : [...(priced?.problems ?? [])];
  // The smith's work: fixed or rolled here, or the stage a DM role chose (only stages the smith reaches)
  const repaired: RepairRecord[] = [];
  if (priced && shop?.payload.smith && decision !== 'decline') {
    for (const [index, line] of priced.repaired.entries()) {
      const chosen = results[index];
      const reachable = repairTargets(shop.payload, context.infoOf(line.ref), context.stages, line.from).map((stage) => stage.id);
      const allowed = [...reachable, line.from ?? context.defaultCondition ?? ''];
      const outcome = chosen !== undefined ? (allowed.includes(chosen) ? { to: chosen } : null) : smithOutcome(context.stages, line, shop.payload.smith, () => 1 + Math.floor(random() * 20));
      if (!outcome) {
        if (decision === 'auto') return 'waiting';
        problems.push('not-repairing');
        break;
      }
      repaired.push({ ...line, ...outcome });
    }
  }
  if (priced && problems.length === 0) {
    const holds = await customerHolds(campaignId, keys, context, request);
    if (holds === null && decision === 'auto') return 'waiting';
    if (holds === false) problems.push('not-held');
  }
  const declined = !priced || problems.length > 0;
  try {
    await decideShopRequest(campaignId, distributionId, declined ? 'declined' : 'applied');
  } catch {
    // Another DM browser decided it, or the player withdrew it
    return null;
  }
  if (!shop || !priced) return 'declined';
  const event: ShopEvent = {
    id: distributionId,
    at: new Date().toISOString(),
    characterId,
    status: declined ? 'declined' : 'booked',
    bought: priced.bought,
    sold: priced.sold,
    total: priced.total,
    ...(declined ? { reason: problems[0] } : {}),
    ...(!declined && repaired.length > 0 ? { repaired, returnId: uuidV7(), returned: false } : {}),
    // Declined repairs stay in the journal as asked, nothing comes back
    ...(declined && priced.repaired.length > 0 ? { repaired: priced.repaired } : {}),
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
  if (event.returnId) await returnRepairs(campaignId, shop.id, event, keys, identity).catch((err: unknown) => console.error('[shops] Giving repaired items back failed:', err));
  return declined ? 'declined' : 'booked';
}

/**
 * Gives the repaired items of a booked trade back as a DM entry whose id is
 * the event's `returnId`, then marks the event returned. When the entry is
 * already in the ledger (an earlier attempt failed after writing it), only
 * the mark is set, so nothing comes back twice.
 */
async function returnRepairs(campaignId: string, shopId: string, event: ShopEvent, keys: CampaignKeys, identity: Identity): Promise<void> {
  if (!event.returnId || event.returned || !event.repaired?.every((line) => line.to)) return;
  const response = await fetchInventory(campaignId, [event.characterId]);
  const { entries } = await openInventory(campaignId, response, { kind: 'dm', keys });
  if (!entries.some((opened) => opened.change.id === event.returnId)) {
    await recordInventoryChanges(
      campaignId,
      keys,
      identity,
      response,
      [{ id: event.returnId, characterId: event.characterId, coins: {}, items: event.repaired.map((line) => ({ ref: line.ref, quantity: line.quantity, condition: line.to! })), reason: '' }],
      null,
    );
  }
  await updateShop(
    campaignId,
    shopId,
    (shop, secret) => ({ shop, secret: { ...secret, journal: secret.journal.map((entry) => (entry.id === event.id ? { ...entry, returned: true } : entry)) } }),
    keys,
    identity,
  );
}

/** Repairs booked but not yet given back (a failed write), retried by the automat */
async function returnPendingRepairs(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<void> {
  const shops = await loadShops(campaignId, keys, identity);
  for (const shop of shops) {
    for (const event of shop.secret?.payload.journal ?? []) {
      if (event.status !== 'booked' || !event.returnId || event.returned) continue;
      await returnRepairs(campaignId, shop.id, event, keys, identity).catch((err: unknown) => console.error('[shops] Giving repaired items back failed:', err));
    }
  }
}

async function openRequests(campaignId: string, keys: CampaignKeys, identity: Identity) {
  const response = await fetchPendingInventory(campaignId);
  if (!response.entries.some((entry) => entry.shopId)) return null;
  const [book, opened] = await Promise.all([
    loadCurrencyBook(campaignId, keys, identity)
      .then((loaded) => loaded.book)
      .catch(() => defaultCurrencyBook()),
    openInventory(campaignId, response, { kind: 'dm', keys }),
  ]);
  const requests = openShopRequests(opened.entries, book).sort((a, b) => a.entry.createdAt.localeCompare(b.entry.createdAt));
  return { response, requests };
}

/**
 * Checks and books every open shop request the DM can open, except haggled
 * ones and those whose holdings can't be checked (they wait for
 * `decideShopOrder`). Runs in every open DM
 * browser; when two run at once, the server lets only one decide a request
 * and the other skips it.
 */
export async function processShopRequests(campaignId: string, keys: CampaignKeys, identity: Identity, random: () => number = Math.random): Promise<BookingResult> {
  const result: BookingResult = { booked: 0, declined: 0 };
  if (!keys.dmKeypair) return result;
  await returnPendingRepairs(campaignId, keys, identity);
  const open = await openRequests(campaignId, keys, identity);
  if (!open) return result;
  // Entries that can't be opened or don't parse as shop requests are declined, so they don't wait forever
  const broken = open.response.entries.filter((entry) => entry.shopId && entry.distributionId && !open.requests.some((request) => request.entry.id === entry.id));
  for (const entry of broken) {
    await decideShopRequest(campaignId, entry.distributionId!, 'declined').catch(() => undefined);
    result.declined++;
  }
  const shops = await loadShops(campaignId, keys, identity);
  const shopOf = (request: OpenedEntry) => shops.find((shop) => shop.id === request.change.shop?.id)?.payload ?? null;
  const automatic = open.requests.filter((request) => !needsDmDecision(request, shopOf(request)));
  if (automatic.length === 0) return result;
  const context = await bookingContext(campaignId, keys, identity, automatic);
  for (const request of automatic) {
    const outcome = await bookRequest(campaignId, keys, identity, context, request, 'auto', random);
    if (outcome === 'booked' || outcome === 'declined') result[outcome]++;
  }
  return result;
}

/** An order waiting for a DM role, priced with the shop as it is now */
export interface DecisionRequest {
  distributionId: string;
  shopId: string;
  characterId: string;
  createdAt: string;
  /** Haggling totals the customer's browser rolled, by order line (empty when not haggled) */
  haggle: Record<string, number>;
  /** The customer's holdings can't be checked here (no derivable sheet) */
  unchecked: boolean;
  /** The DM role chooses the stage each repair reaches (Q3) */
  decidesRepairs: boolean;
  priced: PricedOrder | null;
}

/**
 * Orders waiting for a DM decision, oldest first: haggled ones and those
 * whose customer holdings the automat can't check (audit WP-05).
 */
export async function loadDecisionRequests(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<DecisionRequest[]> {
  if (!keys.dmKeypair) return [];
  const open = await openRequests(campaignId, keys, identity);
  if (!open || open.requests.length === 0) return [];
  const context = await bookingContext(campaignId, keys, identity, open.requests);
  const shops = await loadShops(campaignId, keys, identity);
  const result: DecisionRequest[] = [];
  for (const request of open.requests) {
    const characterId = request.entry.characterId!;
    const unchecked = (await context.base(characterId)) === null;
    const trade = request.change.shop!;
    const shop = shops.find((item) => item.id === trade.id);
    if (!unchecked && !needsDmDecision(request, shop?.payload)) continue;
    const customer: Customer = { characterId, partyIds: partiesOf(characterId, context.memberships, true) };
    result.push({
      distributionId: request.entry.distributionId!,
      shopId: trade.id,
      characterId,
      createdAt: request.entry.createdAt,
      haggle: trade.order.haggle,
      unchecked,
      decidesRepairs: shop?.payload.smith?.mode === 'dm',
      priced: shop
        ? checkTrade(shop.payload, shop.secret?.payload ?? emptyShopSecret(shop.id), trade.order, { items: request.change.items, coinValue: standardValue(request.change.coins, context.book) }, context.infoOf, customer, context.stages)
        : null,
    });
  }
  return result;
}

/** A DM role books (after every check it can make) or declines an open order; null when it was decided elsewhere */
export async function decideShopOrder(
  campaignId: string,
  keys: CampaignKeys,
  identity: Identity,
  distributionId: string,
  approve: boolean,
  results: readonly string[] = [],
  random: () => number = Math.random,
): Promise<'booked' | 'declined' | null> {
  const open = await openRequests(campaignId, keys, identity);
  const request = open?.requests.find((item) => item.entry.distributionId === distributionId);
  if (!request) return null;
  const context = await bookingContext(campaignId, keys, identity, [request]);
  const outcome = await bookRequest(campaignId, keys, identity, context, request, approve ? 'approve' : 'decline', random, results);
  return outcome === 'waiting' ? null : outcome;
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
  const [book, conditions] = await Promise.all([
    loadCurrencyBook(campaignId, keys, identity)
      .then((loaded) => loaded.book)
      .catch(() => defaultCurrencyBook()),
    loadConditionSettings(campaignId, keys, identity)
      .then((loaded) => loaded.settings)
      .catch(() => null),
  ]);
  // The ledger alone (without the starting equipment): bought items came
  // through it. With the campaign's conditions, so lines keep their stage.
  const holdings = applyInventoryChanges({ items: [], coins: 0 }, countingChanges(entries, characterId, book, conditions), book, defaultConditionOf(conditions));
  const missingItems = [...booked.change.items.filter((item): item is { ref: string; quantity: number; condition?: string } => 'ref' in item && item.quantity > 0), ...returnedLines(event)]
    .flatMap((item) => {
      const held = holdings.items.filter((line) => 'ref' in line && line.ref === item.ref && (line.condition ?? '') === (item.condition ?? '')).reduce((sum, line) => sum + line.quantity, 0);
      return held < item.quantity ? [{ ...item, quantity: item.quantity - held }] : [];
    });
  const received = standardValue(Object.fromEntries(Object.entries(booked.change.coins).filter(([, count]) => count > 0)), book) ?? 0;
  const heldValue = standardValue(Object.fromEntries(Object.entries(holdings.coins).filter(([key]) => splitCoinKey(key)?.currencyId === STANDARD_CURRENCY)), book) ?? 0;
  return { change: booked.change, missingItems, missingCoins: event.total < 0 && heldValue < received };
}

/** Repaired items the smith gave back: an undo takes them again (the request gives back the item as it came in) */
const returnedLines = (event: ShopEvent): { ref: string; quantity: number; condition: string }[] =>
  event.returned ? (event.repaired ?? []).flatMap((line) => (line.to ? [{ ref: line.ref, quantity: line.quantity, condition: line.to }] : [])) : [];

/**
 * Undoes a booked trade: a DM entry with the request's coins and items
 * inverted (`moneyOnly`: coins only, the goods stay), repaired items taken
 * back again, stock and cash back, the journal event marked undone and a
 * log entry.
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
        items: moneyOnly ? [] : [...preview.change.items.map((item) => ({ ...item, quantity: -item.quantity })), ...returnedLines(event).map((line) => ({ ...line, quantity: -line.quantity }))],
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
