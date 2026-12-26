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
 *   Without a DM online the request waits, and so it does while the order,
 *   the shop or the customer's entries can't be read (after a change of the
 *   DM key): nothing is decided on half a ledger.
 * - Undo writes a counter entry of a DM role (the exact coins and items of
 *   the request, inverted) and restores stock and cash.
 * - Papers (plan 20261221_plan_next_stage/07): the shop shows them from
 *   outside, the secret row knows the documents. What concerns the documents
 *   themselves is in src/lib/documents/shopPapers.ts, loaded only for shops
 *   with papers; they change hands in the same step as the rows.
 */
import { fetchWire } from '../api/client';
import { apiFetch } from '../api/request';
import { looseObject } from '../api/wire';
import { keepAiMark } from '../campaignContent/aiMark';
import type { Identity } from '../crypto/identity';
import { changedKeys, ensureCampaignKeys, type CampaignKeys } from '../campaign/keys';
import { campaignPath } from '../campaign/invites';
import { uuidV7 } from '../crypto/campaignContent';
import { ContentRequestError, deleteCampaignContent, fetchCampaignContent, fetchContentOutline, openCampaignContent, requestContentOutline, saveCampaignContent, sealCampaignContent, sealedStored, type ContentHandle, type SealedSave } from '../campaignContent/client';
import { SHOP_CONTENT } from './kinds';
import { saveWithRetry, type CampaignLibrary } from '../campaignContent/library';
import type { ContentRecord } from '../campaignContent/wire';
import type { PaperStore, PaperTarget, SealedPaper } from '../documents/shopPapers';
import type { CampaignContentVisibility } from '../../types/database.types';
import { audiencePlan, fetchWikiRecipients, mayHaveAudience, type WikiRecipients } from '../wiki/store';
import { STANDARD_CURRENCY, currencyOf, defaultCurrencyBook, purseValue, splitCoinKey, type CurrencyBook, type Purse } from '../campaign/currency';
import { loadCurrencyBook } from '../campaign/currencyStore';
import { decidesAlone, itemsUnreadable, loadDecisionRules, type DecisionRules } from '../campaign/decisionRules';
import { fetchMemberships, partiesOf } from '../campaign/parties';
import {
  countingChanges,
  decideShopRequest,
  fetchInventory,
  fetchPendingInventory,
  isAlreadyDecided,
  incompleteHolders,
  openInventory,
  openShopRequests,
  sealCharacterEntry,
  recordShopRequest,
  type ChangeDraft,
  outlookOf,
  type OpenedEntry,
  type UnreadOutlook,
} from '../campaign/inventoryStore';
import { applyInventoryChanges, holdingsCover, itemKey, withDefaultCondition, type Holdings, type InventoryChange } from '../campaign/inventory';
import { activeStages, type ConditionSettings, type ConditionStage } from '../items/conditions';
import { defaultConditionOf } from '../items/carried';
import { fetchCampaignRecords } from '../characters/client';
import type { CampaignCharacterRecord } from '../characters/wire';
import type { ContentSource } from '../rules/srd521/content';
import type { CharacterSheet } from '../rules/srd521/types';
import { loadWizardSources } from '../srd/wizardSources';
import { loadCharacterBases } from '../campaign/startingEquipment';
import { loadConditionSettings } from '../items/conditionStore';
import { parseContentData } from '../srd/schema';
import { srdEntries } from '../srd/entries';
import { addJournalEvent, addPlundered, emptyShopSecret, shelfPapers, shelve, splitAdjustmentNotes, withoutDocuments, withoutPapers, type BaseStockLine, type DeclineReason, type PlunderRecord, type RepairRecord, type ShelfPaper, type ShopEvent, type ShopPayload, type ShopSecretPayload } from './shop';
import { bookCash, bookStock, checkTrade, restockShop, plunderShop, itemInfoOf, orderItems, repairTargets, smithOutcome, type Customer, type ItemInfo, type PricedOrder, type ShopOrder } from './order';
import { hiddenLinksOf, keptShopLinks, linksOfShop, mergeShopLinks, NO_SHOP_LINKS, sameShopLinks, SHOP_LINK_FIELDS, splitShopLinks, storedShop, withHiddenLinks, withShopLinks, type ShopLinks, type SplitShopLinks } from './links';
import { contentVisibility } from '../world';
import { stillNamed, type OnHiding, type VisibilityOf } from '../world/links';
import { compareLabels } from '../ui/collate';
import { isObject } from '../validate';
import { MAX_MOVED_PAPERS, REQUEST_DECIDED, type ShopOrderDecision, type ShopRowsBody } from './rowsWire';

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

interface OpenedShops {
  shops: OpenShop[];
  /** Rows for DM roles these keys don't open */
  closedIds: Set<string>;
  /** Every row that was loaded */
  known: Set<string>;
  /** Whether a shop is there but can't be read, or its cash and journal can't (which secret row is whose stands inside it) */
  unread: (shopId: string) => boolean;
}

async function openShops(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<OpenedShops> {
  const records = await fetchCampaignContent(campaignId, ['shop', 'shop_secret']);
  const shops: Omit<OpenShop, 'secret'>[] = [];
  const secrets = new Map<string, NonNullable<OpenShop['secret']>>();
  const closedIds = new Set<string>();
  const closed: ContentRecord[] = [];
  await Promise.all(
    records.map(async (record) => {
      const opened = await openCampaignContent(SHOP_CONTENT, record, keys, identity).catch(() => null);
      if (!opened?.ok) {
        closed.push(record);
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
  return {
    shops: whole,
    closedIds,
    known: new Set(records.map((record) => record.id)),
    unread: (shopId) => closed.some((record) => record.id === shopId || (record.kind === 'shop_secret' && !secrets.has(shopId))),
  };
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
 * Papers go the same way: the shop never offers one the secret row doesn't know.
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
  const newPapers = Object.keys(secret.papers ?? {}).some((paper) => !before.papers?.[paper]);
  if (current && (leaving || newPapers || !sameShopLinks(during, wasHidden))) {
    held = { ...withHiddenLinks(before, during), ...(newPapers ? { papers: { ...before.papers, ...secret.papers } } : {}) };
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
  /** Papers on the shelf with their documents; missing: they stay as they are (`payload.papers` is never read) */
  papers?: ShelfPaper[];
  previous: OpenShop | null;
}

/** Stores the shop row and its secret row; logs when a merchant moved. Returns the shop id. */
export async function saveShop(input: SaveShopInput, recipients: ShopRecipients, keys: CampaignKeys, identity: Identity): Promise<string> {
  const { campaignId, previous } = input;
  const id = previous?.id ?? input.id;
  // Reasons of price adjustments are DM notes: only the secret row keeps them
  const split = splitAdjustmentNotes(input.payload.adjustments);
  const base = previous?.secret?.payload ?? emptyShopSecret(id);
  const papers = input.papers ?? shelfPapers(previous?.payload ?? {}, base);
  const { papers: _shown, ...entered } = input.payload;
  const payload: ShopPayload = keepAiMark({ ...entered, adjustments: split.adjustments, ...(papers.length > 0 ? { papers: papers.map(({ id: paper, look, price }) => ({ id: paper, look, price })) } : {}) }, previous?.payload);
  if (input.visibility !== 'selected') delete payload.audience;
  let visibility: CampaignContentVisibility = input.visibility;
  let shopRecipients: ReturnType<typeof audiencePlan>['recipients'] | undefined;
  if (input.visibility === 'selected') {
    const target = audiencePlan(payload.audience ?? 'gm', recipients, previous?.record ?? null);
    visibility = target.visibility;
    if (target.visibility === 'selected' && (target.stale || previous?.visibility !== 'selected')) shopRecipients = target.recipients;
  }
  const { baseStock: _old, adjustmentNotes: _oldNotes, papers: _oldPapers, ...rest } = base;
  const secret: ShopSecretPayload = {
    ...rest,
    cash: input.cash,
    notes: input.notes.trim(),
    ...(input.baseStock.length > 0 ? { baseStock: input.baseStock } : {}),
    ...(Object.keys(split.notes).length > 0 ? { adjustmentNotes: split.notes } : {}),
    ...(papers.length > 0 ? { papers: Object.fromEntries(papers.map((paper) => [paper.id, paper.documentId])) } : {}),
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

/** The order was decided meanwhile, on another device or by the customer */
class RequestDecidedError extends Error {}

/** Seals the papers that change hands with a save, for the keys it uses */
type MovePapers = (using: CampaignKeys) => Promise<SealedPaper[]>;

/**
 * Stores what changed of a shop and its secret row in one step, with the
 * decision of the order it books, an entry for the customer and the papers
 * that change hands: all of it or nothing. Links to a hidden place or merchant go to the secret row. Throws
 * `RequestDecidedError` when someone else decided the order, and 409 when a
 * row is no longer the one loaded.
 */
async function storeRows(campaignId: string, current: OpenShop, next: { shop: ShopPayload; secret: ShopSecretPayload }, keys: CampaignKeys, identity: Identity, more: { order?: ShopOrderDecision; entry?: ChangeDraft; papers?: MovePapers } = {}): Promise<void> {
  const secret = current.secret?.payload ?? emptyShopSecret(current.id);
  const links = linksOfShop(next.shop);
  const storedLinks = current.stored ?? linksOfShop(current.payload);
  const visible = sameShopLinks(links, linksOfShop(current.payload)) ? null : await contentVisibility(campaignId);
  const split = visible ? splitShopLinks(links, storedLinks, (id) => visible.get(id)) : keptShopLinks(links, storedLinks);
  const nextShop = withShopLinks(next.shop, split.open);
  const nextSecret = withHiddenLinks(next.secret, split.hidden);
  // The shop goes along when its secret row lets go of a link: another browser that is still hiding it is refused then
  const clearing = !sameShopLinks(hiddenLinksOf(secret), split.hidden);
  const shopChanges = clearing || JSON.stringify(nextShop) !== JSON.stringify(storedShop(current));
  const secretChanges = JSON.stringify(nextSecret) !== JSON.stringify(secret);
  if (!shopChanges && !secretChanges) return;
  const { order, entry, papers } = more;
  const handle = current.secret?.handle;
  const secretId = handle?.id ?? uuidV7();
  const store = async (using: CampaignKeys): Promise<void> => {
    const sealed: SealedSave[] = [];
    if (shopChanges) sealed.push(await sealCampaignContent(SHOP_CONTENT, { campaignId, kind: 'shop', visibility: current.visibility, payload: nextShop, previous: current.handle }, using, identity));
    if (secretChanges) sealed.push(await sealCampaignContent(SHOP_CONTENT, { campaignId, kind: 'shop_secret', visibility: 'gm', payload: nextSecret, ...(handle ? { previous: handle } : { id: secretId }) }, using, identity));
    const recorded = entry && (await sealCharacterEntry(campaignId, using, identity, await fetchInventory(campaignId, [entry.characterId!]), entry));
    const moved = papers ? await papers(using) : [];
    const body: ShopRowsBody = { rows: sealed.map((row) => ({ id: row.handle.id, ...row.body })), ...(order ? { order } : {}), ...(recorded ? { entry: recorded } : {}), ...(moved.length > 0 ? { papers: moved.map(({ rows }) => rows) } : {}) };
    await saveWithRetry(() =>
      fetchWire(`/api/campaigns/${campaignId}/shop-rows`, { method: 'POST', body: JSON.stringify(body) }, looseObject({}), (status, message, answer) =>
        isObject(answer) && answer.code === REQUEST_DECIDED ? new RequestDecidedError(message) : new ContentRequestError(status, message ?? ''),
      ),
    );
    for (const row of [...sealed, ...moved.flatMap(({ saved }) => saved)]) sealedStored(row);
  };
  try {
    await store(keys);
  } catch (err) {
    // Only a new secret row, an entry and papers are sealed for the DM key; when it was replaced meanwhile, once more for the new one (as saveCampaignContent does)
    const usesKeys = !!entry || !!papers || (secretChanges && !handle);
    const changed = usesKeys && isOutdated(err) ? await newKeys(keys, identity) : null;
    if (!changed) throw err;
    await store(changed);
  }
}

/** The campaign's keys when they were replaced; not knowing leaves the refusal as it is, which has the caller read the shop again */
const newKeys = (keys: CampaignKeys, identity: Identity): Promise<CampaignKeys | null> =>
  changedKeys(keys, identity).catch(() => {
    console.error('[shops] Looking for replaced campaign keys failed');
    return null;
  });

const isOutdated = (err: unknown): boolean => err instanceof ContentRequestError && err.status === 409;

/** The rows of a shop as they should be, and what the customer gets or gives back with it */
interface ShopChange {
  shop: ShopPayload;
  secret: ShopSecretPayload;
  /** Recorded with the secret row, whose journal has to say so: a second try then finds it there */
  entry?: ChangeDraft;
  papers?: MovePapers;
}

/**
 * Applies a change to the newest shop and secret rows and stores what
 * changed; reloads and tries again when another DM browser saved in between
 * (then nothing of the first try was stored). A shop whose cash and journal
 * can't be read is left alone, otherwise empty ones would take their place.
 */
export async function updateShop(
  campaignId: string,
  shopId: string,
  change: (shop: ShopPayload, secret: ShopSecretPayload) => ShopChange | Promise<ShopChange>,
  keys: CampaignKeys,
  identity: Identity,
): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    const { shops, unread } = await openShops(campaignId, keys, identity);
    if (unread(shopId)) throw new ContentRequestError(409, 'shop unreadable');
    const current = shops.find((shop) => shop.id === shopId);
    if (!current) return;
    const secret = current.secret?.payload ?? emptyShopSecret(shopId);
    try {
      const { entry, papers, ...next } = await change(current.payload, secret);
      return await storeRows(campaignId, current, next, keys, identity, { ...(entry ? { entry } : {}), ...(papers ? { papers } : {}) });
    } catch (err) {
      if (attempt >= 2 || !isOutdated(err)) throw err;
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

/**
 * Item prices and categories for the booking: SRD items from the rules file
 * the browser keeps (no address names what a shop sells, [SEC-1]), campaign
 * items from the library. Null means the item doesn't exist; `failed` names
 * what could not be loaded, and an order with such an item waits.
 */
async function itemInfoResolver(library: CampaignLibrary | null, refs: readonly string[]): Promise<{ infoOf: (ref: string) => ItemInfo | null; failed: ReadonlySet<string> }> {
  const infos = new Map<string, ItemInfo | null>();
  const srd = [...new Set(refs.filter((ref) => ref.startsWith('srd:item:')))];
  const items =
    srd.length > 0
      ? await srdEntries('item').catch((err: unknown) => {
          console.error('[shops] Loading the item prices failed:', err);
          return null;
        })
      : null;
  for (const ref of srd) {
    const entry = items?.get(ref.slice('srd:item:'.length));
    const data = entry ? parseContentData('item', entry.data) : null;
    infos.set(ref, data ? itemInfoOf(data, ref) : null);
  }
  const failed = new Set(items ? [] : srd);
  for (const entry of library?.entries ?? []) {
    const data = entry.kind === 'item' ? parseContentData('item', entry.payload.data) : null;
    if (data) infos.set(`campaign:${entry.id}`, itemInfoOf(data, `campaign:${entry.id}`));
  }
  return { infoOf: (ref) => infos.get(ref.startsWith('campaign:') ? ref.split('@')[0] : ref) ?? null, failed };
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
  /** Null when they could not be loaded: prices may depend on the customer's parties */
  memberships: Awaited<ReturnType<typeof fetchMemberships>> | null;
  infoOf: (ref: string) => ItemInfo | null;
  /** Items whose prices could not be loaded */
  failedItems: ReadonlySet<string>;
  rules: DecisionRules;
  /** Starting equipment of a character; null when its sheet can't be derived here (NPCs, unreadable sheets or rules content) */
  base: (characterId: string) => Promise<CharacterSheet['equipment'] | null>;
}

async function bookingContext(campaignId: string, keys: CampaignKeys, identity: Identity, requests: readonly OpenedEntry[]): Promise<BookingContext> {
  const [rules, memberships] = await Promise.all([
    loadDecisionRules(campaignId, keys, identity),
    fetchMemberships(campaignId).catch((err: unknown) => {
      console.error('[shops] Loading the parties failed:', err);
      return null;
    }),
  ]);
  const { book, conditions: settings } = rules;
  const refs = requests.flatMap((request) => [...request.change.items.flatMap((item) => ('ref' in item ? [item.ref] : [])), ...(request.change.shop?.order.sell.map((line) => line.ref) ?? [])]);
  const shops = await loadShops(campaignId, keys, identity);
  const { infoOf, failed: failedItems } = await itemInfoResolver(rules.context?.library ?? null, [...refs, ...shops.flatMap((shop) => shop.payload.stock.map((line) => line.ref))]);
  let sheets: Promise<{ records: CampaignCharacterRecord[]; sources: ContentSource[] }> | null = null;
  const bases = new Map<string, Promise<CharacterSheet['equipment'] | null>>();
  const base = (characterId: string) => {
    if (rules.contentMissing) return Promise.resolve(null);
    if (!bases.has(characterId)) {
      sheets ??= Promise.all([fetchCampaignRecords(campaignId), loadWizardSources()]).then(([records, sources]) => ({ records, sources }));
      bases.set(
        characterId,
        sheets
          .then(async ({ records, sources }) => {
            const record = records.find((item) => item.id === characterId);
            if (!record) return null;
            const derived = (await loadCharacterBases(campaignId, [record], keys, identity, sources, rules.context ?? undefined)).get(characterId);
            return derived && !derived.incomplete ? derived.equipment : null;
          })
          .catch((err: unknown) => {
            console.error('[shops] Deriving the starting equipment failed:', err);
            return null;
          }),
      );
    }
    return bases.get(characterId)!;
  };
  return { book, stages: activeStages(settings), defaultCondition: defaultConditionOf(settings), conditions: settings, memberships, infoOf, failedItems, rules, base };
}

/** Whether the customer holds what the request pays and sells; null when its starting equipment can't be derived here or its ledger can't be read in full */
async function customerHolds(campaignId: string, keys: CampaignKeys, context: BookingContext, request: OpenedEntry): Promise<boolean | null> {
  const characterId = request.entry.characterId!;
  const base = await context.base(characterId);
  if (!base) return null;
  const { entries, unread } = await openInventory(campaignId, await fetchInventory(campaignId, [characterId]), { kind: 'dm', keys });
  if (incompleteHolders(unread).has(characterId)) return null;
  const holdings = applyInventoryChanges(base, countingChanges(entries, characterId, context.book, context.conditions), context.book, context.defaultCondition);
  return holdingsCover(holdings, request.change, context.defaultCondition);
}

/** Whether something the order's price depends on can't be read here: currencies, conditions, the customer's parties or an item of the order */
function rulesUnread({ rules, memberships, failedItems }: BookingContext, request: OpenedEntry, shop: OpenShop | undefined): boolean {
  if (rules.unreadable || !memberships) return true;
  const order = request.change.shop?.order;
  const refs = [
    ...request.change.items.flatMap((item) => ('ref' in item ? [item.ref] : [])),
    ...(order?.sell ?? []).map((line) => line.ref),
    ...(shop?.payload.stock ?? []).filter((line) => order?.buy.some((bought) => bought.stockId === line.id)).map((line) => line.ref),
  ];
  return itemsUnreadable(rules, refs) || refs.some((ref) => failedItems.has(ref));
}

/** Whether the server says that the request was decided already */
const isDecided = (err: unknown): boolean => err instanceof RequestDecidedError || isAlreadyDecided(err);

/** Declines an order without a word in the shop's journal; null when it was decided already */
async function declineOnly(campaignId: string, distributionId: string): Promise<'declined' | null> {
  try {
    await decideShopRequest(campaignId, distributionId, 'declined');
    return 'declined';
  } catch (err) {
    if (isDecided(err)) return null;
    throw err;
  }
}

const paperModule = () => import('../documents/shopPapers');

/** Seals papers for their new holders; the wax first, right before they are stored */
const moving =
  (campaignId: string, targets: readonly PaperTarget[], identity: Identity): MovePapers =>
  async (using) => {
    const { closeWax, sealPaper } = await paperModule();
    const sealed = await Promise.all(targets.map((target) => sealPaper(campaignId, target, using, identity)));
    await closeWax(campaignId, targets);
    return sealed;
  };

/** What a look at the ordered papers brought: whoever sells them, why not, and the shelf as it should be then */
type PaperSale = { state: 'ready'; targets: PaperTarget[] } | { state: 'waiting' } | { state: 'refused'; reason: DeclineReason; shop: ShopPayload; secret: ShopSecretPayload };

/** Whether the ordered papers can go to their customer. The documents are read anew each time: somebody may have given one away. */
async function sellPapers(campaignId: string, ids: readonly string[], characterId: string, shop: ShopPayload, secret: ShopSecretPayload, store: () => Promise<PaperStore>): Promise<PaperSale> {
  const papers = shelfPapers(shop, secret).filter((paper) => ids.includes(paper.id));
  const without = (gone: readonly string[]) => ({ shop: withoutPapers(shop, gone), secret: withoutDocuments(secret, gone) });
  // Without a document behind it a paper can never be sold
  if (papers.length < ids.length) return { state: 'refused', reason: 'paper-gone', ...without(ids.filter((id) => !papers.some((paper) => paper.id === id))) };
  const { judgeShelf, seenAnew, targetOf } = await paperModule();
  const known = await store();
  const targets: PaperTarget[] = [];
  for (const paper of papers) {
    const found = judgeShelf(paper, known);
    if (found.state === 'waiting') return { state: 'waiting' };
    if (found.state === 'gone') return { state: 'refused', reason: 'paper-gone', ...without([paper.id]) };
    if (found.state === 'changed') {
      const { documentId, ...shown } = seenAnew(paper, found.look);
      const left = without([paper.id]);
      return {
        state: 'refused',
        reason: 'paper-changed',
        shop: { ...shop, papers: (shop.papers ?? []).map((entry) => (entry.id === paper.id ? shown : entry)) },
        secret: { ...left.secret, papers: { ...left.secret.papers, [shown.id]: documentId } },
      };
    }
    const target = targetOf(found.document, `c:${characterId}`, known.recipients);
    if (!target) return { state: 'waiting' };
    targets.push(target);
  }
  return { state: 'ready', targets };
}

const freshPapers = async (campaignId: string, keys: CampaignKeys, identity: Identity): Promise<PaperStore> => (await paperModule()).loadPaperStore(campaignId, keys, identity);

type Booked = 'booked' | 'declined' | 'waiting' | null;

/**
 * Prices, checks and decides one request and books stock, cash and the
 * journal in the same step. `decision` 'auto' and 'approve' book what passes
 * every check; 'decline' is a DM role saying no. 'auto' leaves a request whose
 * holdings can't be checked waiting for a DM role ('waiting'); 'approve' books
 * it on the DM's word. While the shop or the rules of its prices can't be read nothing is booked
 * ('waiting'); a DM role may still say no. Null when it was decided already: then nothing was
 * stored here. When the shop changed meanwhile the request is priced again.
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
): Promise<Booked> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await bookNow(campaignId, keys, identity, context, request, decision, random, results);
    } catch (err) {
      if (isDecided(err)) return null;
      if (attempt >= 2 || !isOutdated(err)) throw err;
    }
  }
}

async function bookNow(
  campaignId: string,
  keys: CampaignKeys,
  identity: Identity,
  context: BookingContext,
  request: OpenedEntry,
  decision: 'auto' | 'approve' | 'decline',
  random: () => number,
  results: readonly string[],
): Promise<Booked> {
  const trade = request.change.shop!;
  const distributionId = request.entry.distributionId!;
  const characterId = request.entry.characterId!;
  const customer: Customer = { characterId, partyIds: partiesOf(characterId, context.memberships ?? [], true) };
  // Fresh rows for every request: an earlier booking changed stock and cash
  const { shops, unread } = await openShops(campaignId, keys, identity);
  if (unread(trade.id)) return decision === 'decline' ? declineOnly(campaignId, distributionId) : 'waiting';
  const shop = shops.find((item) => item.id === trade.id && item.id === request.entry.shopId);
  if (decision !== 'decline' && rulesUnread(context, request, shop)) return 'waiting';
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
  const secret = shop?.secret?.payload ?? emptyShopSecret(trade.id);
  // Last of all checks: from here on only the order itself is in the way of the paper
  const sale = shop && priced && problems.length === 0 && priced.papers.length > 0 ? await sellPapers(campaignId, trade.order.papers ?? [], characterId, shop.payload, secret, () => freshPapers(campaignId, keys, identity)) : null;
  if (sale?.state === 'waiting') return 'waiting';
  if (sale?.state === 'refused') problems.push(sale.reason);
  // The shop is gone: there is nothing to book
  if (!shop || !priced) {
    await decideShopRequest(campaignId, distributionId, 'declined');
    return 'declined';
  }
  const declined = problems.length > 0;
  const event: ShopEvent = {
    id: distributionId,
    at: new Date().toISOString(),
    characterId,
    status: declined ? 'declined' : 'booked',
    bought: priced.bought,
    sold: priced.sold,
    total: priced.total,
    ...(declined ? { reason: problems[0] } : {}),
    ...(!declined && repaired.length > 0 ? { repaired, returnId: uuidV7(), returned: true } : {}),
    // Declined repairs stay in the journal as asked, nothing comes back
    ...(declined && priced.repaired.length > 0 ? { repaired: priced.repaired } : {}),
    ...(priced.papers.length > 0 ? { papers: priced.papers.map((paper) => ({ ...paper, documentId: secret.papers?.[paper.id] ?? null })) } : {}),
  };
  const sold = priced.papers.map((paper) => paper.id);
  const shelf = sale?.state === 'refused' ? sale : { shop: shop.payload, secret };
  const next = declined
    ? { shop: shelf.shop, secret: addJournalEvent(shelf.secret, event) }
    : { shop: withoutPapers(bookStock(shop.payload, priced.bought), sold), secret: addJournalEvent({ ...withoutDocuments(secret, sold), cash: bookCash(secret.cash, priced.total) }, event) };
  const entry = event.returnId ? repairedEntry(event, event.returnId) : undefined;
  await storeRows(campaignId, shop, next, keys, identity, { order: { distributionId, decision: declined ? 'declined' : 'applied' }, ...(entry ? { entry } : {}), ...(sale?.state === 'ready' ? { papers: moving(campaignId, sale.targets, identity) } : {}) });
  return declined ? 'declined' : 'booked';
}

/** The DM entry that gives the repaired items of a trade back; its id is the event's `returnId` */
const repairedEntry = (event: ShopEvent, id: string): ChangeDraft => ({
  id,
  characterId: event.characterId,
  coins: {},
  items: (event.repaired ?? []).flatMap((line) => (line.to ? [{ ref: line.ref, quantity: line.quantity, condition: line.to }] : [])),
  reason: '',
});

/**
 * Trades booked before both were stored in one step: gives their repaired
 * items back and marks the event returned. When the entry is already in the
 * ledger (that attempt failed after writing it), only the mark is set.
 * While entries of DM roles can't be read, one of them may be that entry: then
 * it waits.
 */
async function returnRepairs(campaignId: string, shopId: string, { id, characterId }: ShopEvent, keys: CampaignKeys, identity: Identity): Promise<void> {
  await updateShop(
    campaignId,
    shopId,
    async (shop, secret) => {
      const event = secret.journal.find((entry) => entry.id === id);
      const returnId = event?.returnId;
      if (!event || !returnId || event.status !== 'booked' || event.returned || !event.repaired?.every((line) => line.to)) return { shop, secret };
      const { entries, unread } = await openInventory(campaignId, await fetchInventory(campaignId, [characterId]), { kind: 'dm', keys });
      const written = entries.some((opened) => opened.change.id === returnId);
      if (!written && unread.some(({ entry }) => entry.authorRole === 'dm')) return { shop, secret };
      const journal = secret.journal.map((entry) => (entry.id === id ? { ...entry, returned: true } : entry));
      return { shop, secret: { ...secret, journal }, ...(written ? {} : { entry: repairedEntry(event, returnId) }) };
    },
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
  // Closed for now: decided by a DM role only, or after the entry is wrapped for the new key
  const closed = opened.unread.flatMap(({ entry, state }) => (state !== 'damaged' && entry.shopId && entry.distributionId ? [{ entry, state }] : []));
  return { response, requests, closed };
}

/**
 * Checks and books every open shop request the DM can open, except haggled
 * ones and those whose holdings or content can't be read (they wait for
 * `decideShopOrder`). Runs in every open DM
 * browser; when two run at once, the server takes only one decision with its
 * booking and the other skips the request.
 */
export async function processShopRequests(campaignId: string, keys: CampaignKeys, identity: Identity, random: () => number = Math.random): Promise<BookingResult> {
  const result: BookingResult = { booked: 0, declined: 0 };
  if (!decidesAlone(keys)) return result;
  await returnPendingRepairs(campaignId, keys, identity);
  const open = await openRequests(campaignId, keys, identity);
  if (!open) return result;
  // Damaged entries and those that don't parse as shop requests are declined, so they don't wait forever
  const broken = open.response.entries.filter((entry) => entry.shopId && entry.distributionId && !open.closed.some((item) => item.entry === entry) && !open.requests.some((request) => request.entry.id === entry.id));
  for (const entry of broken) {
    try {
      await decideShopRequest(campaignId, entry.distributionId!, 'declined');
      result.declined++;
    } catch (err) {
      if (!isDecided(err)) console.error('[shops] Declining an unreadable order failed:', err);
    }
  }
  const shops = await loadShops(campaignId, keys, identity);
  const shopOf = (request: OpenedEntry) => shops.find((shop) => shop.id === request.change.shop?.id)?.payload ?? null;
  const automatic = open.requests.filter((request) => !needsDmDecision(request, shopOf(request)));
  if (automatic.length === 0) return result;
  const context = await bookingContext(campaignId, keys, identity, automatic);
  for (const request of automatic) {
    try {
      const outcome = await bookRequest(campaignId, keys, identity, context, request, 'auto', random);
      if (outcome === 'booked' || outcome === 'declined') result[outcome]++;
    } catch (err) {
      // It still waits; the next run tries again
      console.error('[shops] Booking an order failed:', err);
    }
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
  /** Why the automat can't check it: no derivable sheet, entries of the customer, the shop's cash, the campaign's currencies, conditions or items, the ordered paper or the order itself can't be read; null when it can */
  unchecked: 'sheet' | 'holdings' | 'shop' | 'rules' | 'papers' | 'order' | null;
  /** Whether entries that can't be read will open by themselves */
  outlook: UnreadOutlook;
  /** The DM role chooses the stage each repair reaches (Q3) */
  decidesRepairs: boolean;
  priced: PricedOrder | null;
}

/**
 * Orders waiting for a DM decision, oldest first: haggled ones and those
 * the automat can't check (audit WP-05). An order that can't be read has no
 * price: a DM role can only decline it.
 */
export async function loadDecisionRequests(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<DecisionRequest[]> {
  if (!keys.dmKeypair) return [];
  const open = await openRequests(campaignId, keys, identity);
  if (!open) return [];
  const result: DecisionRequest[] = open.closed.map(({ entry, state }) => ({
    distributionId: entry.distributionId!,
    shopId: entry.shopId!,
    characterId: entry.characterId ?? '',
    createdAt: entry.createdAt,
    haggle: {},
    unchecked: 'order',
    outlook: outlookOf([{ entry, state }]),
    decidesRepairs: false,
    priced: null,
  }));
  if (open.requests.length === 0) return result;
  const customers = [...new Set(open.requests.map((request) => request.entry.characterId!))];
  const [context, { shops, unread }, incomplete] = await Promise.all([
    bookingContext(campaignId, keys, identity, open.requests),
    openShops(campaignId, keys, identity),
    fetchInventory(campaignId, customers)
      .then((response) => openInventory(campaignId, response, { kind: 'dm', keys }))
      .then((ledger) => incompleteHolders(ledger.unread)),
  ]);
  let papers: Promise<PaperStore> | null = null;
  const paperStore = () => (papers ??= freshPapers(campaignId, keys, identity));
  /** Whether the ordered paper can't be handed over yet: it can't be opened here, or its customer has no key this page trusts */
  const papersWait = async (order: ShopOrder, characterId: string, shop: OpenShop | undefined) =>
    Boolean(shop && order.papers) && (await sellPapers(campaignId, order.papers ?? [], characterId, shop!.payload, shop!.secret?.payload ?? emptyShopSecret(shop!.id), paperStore)).state === 'waiting';
  for (const request of open.requests) {
    const characterId = request.entry.characterId!;
    const trade = request.change.shop!;
    const shop = shops.find((item) => item.id === trade.id);
    const unchecked = unread(trade.id) ? 'shop' : rulesUnread(context, request, shop) ? 'rules' : (await papersWait(trade.order, characterId, shop)) ? 'papers' : (await context.base(characterId)) === null ? 'sheet' : incomplete.has(characterId) ? 'holdings' : null;
    if (!unchecked && !needsDmDecision(request, shop?.payload)) continue;
    const customer: Customer = { characterId, partyIds: partiesOf(characterId, context.memberships ?? [], true) };
    result.push({
      distributionId: request.entry.distributionId!,
      shopId: trade.id,
      characterId,
      createdAt: request.entry.createdAt,
      haggle: trade.order.haggle,
      unchecked,
      outlook: incomplete.get(characterId) ?? 'waiting',
      decidesRepairs: shop?.payload.smith?.mode === 'dm',
      priced: shop && unchecked !== 'shop' && unchecked !== 'rules'
        ? checkTrade(shop.payload, shop.secret?.payload ?? emptyShopSecret(shop.id), trade.order, { items: request.change.items, coinValue: standardValue(request.change.coins, context.book) }, context.infoOf, customer, context.stages)
        : null,
    });
  }
  return result.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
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
  if (!request) return !approve && open?.closed.some(({ entry }) => entry.distributionId === distributionId) ? declineOnly(campaignId, distributionId) : null;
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
  /** Whether the character passed the paper on, or lost it: then it stays where it is */
  papersGone: boolean;
}

/** The paper left between the look and the undo: nothing was booked, the preview has to be read again */
export class PaperMovedError extends Error {}

/** The papers of a trade on their way back; null when one of them is not with the character alone any more */
async function returningPapers(campaignId: string, event: ShopEvent, keys: CampaignKeys, identity: Identity): Promise<PaperTarget[] | null> {
  if (!event.papers) return [];
  const [{ returnOf }, store] = await Promise.all([paperModule(), freshPapers(campaignId, keys, identity)]);
  const targets = event.papers.flatMap((paper) => (paper.documentId ? (returnOf(paper.documentId, event.characterId, store) ?? []) : []));
  return targets.length === event.papers.length ? targets : null;
}

/** What of the lines isn't held any more. A line without a stage is held in the default stage, as the ledger counts it. */
export function missingFrom(held: Holdings['items'], lines: readonly UndoPreview['missingItems'][number][], defaultCondition: string | null): UndoPreview['missingItems'] {
  const left = new Map(held.map((line) => [itemKey(line), line.quantity]));
  return lines.map(withDefaultCondition(defaultCondition)).flatMap((line) => {
    const key = itemKey(line);
    const there = Math.min(left.get(key) ?? 0, line.quantity);
    left.set(key, (left.get(key) ?? 0) - there);
    return there < line.quantity ? [{ ...line, quantity: line.quantity - there }] : [];
  });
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
  const missingItems = missingFrom(holdings.items, [...booked.change.items.flatMap((item) => ('ref' in item && item.quantity > 0 ? [item] : [])), ...returnedLines(event)], defaultConditionOf(conditions));
  const received = standardValue(Object.fromEntries(Object.entries(booked.change.coins).filter(([, count]) => count > 0)), book) ?? 0;
  const heldValue = standardValue(Object.fromEntries(Object.entries(holdings.coins).filter(([key]) => splitCoinKey(key)?.currencyId === STANDARD_CURRENCY)), book) ?? 0;
  return { change: booked.change, missingItems, missingCoins: event.total < 0 && heldValue < received, papersGone: (await returningPapers(campaignId, event, keys, identity)) === null };
}

/** Repaired items the smith gave back: an undo takes them again (the request gives back the item as it came in) */
const returnedLines = (event: ShopEvent): { ref: string; quantity: number; condition: string }[] =>
  event.returned ? (event.repaired ?? []).flatMap((line) => (line.to ? [{ ref: line.ref, quantity: line.quantity, condition: line.to }] : [])) : [];

/**
 * Undoes a booked trade in one step: a DM entry with the request's coins and
 * items inverted (`moneyOnly`: coins only, the goods stay), repaired items
 * taken back again, stock and cash back and the journal event marked undone;
 * then a log entry. A paper goes back on the shelf unless `preview` says that
 * it is gone; it stays with the DM roles when the shelf is full. Nothing happens when another device undid it first.
 */
export async function undoShopTrade(campaignId: string, shopId: string, event: ShopEvent, preview: UndoPreview, moneyOnly: boolean, keys: CampaignKeys, identity: Identity): Promise<void> {
  const coins = Object.fromEntries(Object.entries(preview.change.coins).map(([key, count]) => [key, -count]));
  let undone = false;
  await updateShop(
    campaignId,
    shopId,
    async (shop, secret) => {
      const current = secret.journal.find((entry) => entry.id === event.id) ?? event;
      undone = current.status === 'booked';
      if (!undone) return { shop, secret };
      const items = moneyOnly ? [] : [...preview.change.items, ...returnedLines(current)].map((item) => ({ ...item, quantity: -item.quantity }));
      const returning = moneyOnly || preview.papersGone ? [] : await returningPapers(campaignId, current, keys, identity);
      if (!returning) throw new PaperMovedError();
      let shelf = { shop: moneyOnly ? shop : bookStock(shop, current.bought, -1), secret };
      if (returning.length > 0) {
        const { shelfLook } = await paperModule();
        // Under a new id: whoever ordered it before it was sold hasn't seen how it looks now
        for (const { document } of returning) shelf = shelve(shelf.shop, shelf.secret, { id: uuidV7(), look: shelfLook(document), price: current.papers?.find((paper) => paper.documentId === document.id)?.base ?? 0, documentId: document.id }) ?? shelf;
      }
      return {
        shop: shelf.shop,
        secret: addJournalEvent({ ...shelf.secret, cash: bookCash(secret.cash, current.total, -1) }, { ...current, status: 'undone' }),
        // A paper that cost nothing leaves nothing to give back
        ...(!current.papers || Object.values(coins).some((count) => count !== 0) || items.length > 0 ? { entry: { id: uuidV7(), characterId: event.characterId, coins, items, reason: '' } } : {}),
        ...(returning.length > 0 ? { papers: moving(campaignId, returning, identity) } : {}),
      };
    },
    keys,
    identity,
  );
  if (undone) await logShopEvent(campaignId, shopId, 'shop.undone', event.characterId);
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

type ShopLoot = Pick<ReturnType<typeof plunderShop>, 'items' | 'coins'>;

/** DM roles: empties a shop (stock and cash) and returns what it held (question 17); papers stay until `plunderPapers` */
export async function plunderFromShop(campaignId: string, shopId: string, keys: CampaignKeys, identity: Identity): Promise<ShopLoot> {
  let taken: ShopLoot = { items: [], coins: {} };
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

/** Texts and keys in one request, about; the server takes 3.6 MB with the rows of the shop */
const PLUNDER_BYTES = 2_000_000;

export interface PlunderedPapers {
  /** Papers that arrived, by their id on the shelf */
  given: string[];
  /** Papers that were not there any more: sold or given away meanwhile */
  gone: string[];
  /** Papers still on the shelf: their receiver has no key yet, they can't be read, or the connection broke */
  left: string[];
}

/**
 * DM roles: hands papers of a plundered shop to characters (`c:`) and chests
 * (`p:`). A paper leaves the shelf in the step in which it arrives, as many in
 * one step as fit; whatever breaks off, each paper is on the shelf or with its
 * receiver. When the distribution is taken back later, papers stay where they
 * are, as goods do.
 */
export async function plunderPapers(campaignId: string, shopId: string, targets: readonly { id: string; to: string }[], keys: CampaignKeys, identity: Identity): Promise<PlunderedPapers> {
  const result: PlunderedPapers = { given: [], gone: [], left: [] };
  const recordId = uuidV7();
  const at = new Date().toISOString();
  let open = [...targets];
  while (open.length > 0) {
    let step: PlunderedPapers = { given: [], gone: [], left: [] };
    try {
      await updateShop(
        campaignId,
        shopId,
        async (shop, secret) => {
          step = { given: [], gone: [], left: [] };
          const shelf = shelfPapers(shop, secret);
          const [{ judgeShelf, paperBytes, targetOf }, store] = await Promise.all([paperModule(), freshPapers(campaignId, keys, identity)]);
          const moved: PaperTarget[] = [];
          const papers: PlunderRecord['papers'] = [];
          let bytes = 0;
          for (const { id, to } of open) {
            const paper = shelf.find((entry) => entry.id === id);
            // The Dungeon Master hands it over: how it looked on the shelf doesn't matter
            const found = paper && judgeShelf(paper, store);
            const current = found?.state === 'changed' ? judgeShelf({ ...paper!, look: found.look }, store) : found;
            // One document on two places of the shelf goes once
            if (!current || current.state === 'gone' || (current.state === 'ready' && moved.some(({ document }) => document.id === current.document.id))) {
              step.gone.push(id);
              continue;
            }
            const target = current.state === 'ready' ? targetOf(current.document, to, store.recipients) : null;
            if (!target) {
              step.left.push(id);
              continue;
            }
            if (moved.length > 0 && (moved.length >= MAX_MOVED_PAPERS || bytes + paperBytes(target) > PLUNDER_BYTES)) break;
            bytes += paperBytes(target);
            moved.push(target);
            papers.push({ id, documentId: target.document.id, to });
            step.given.push(id);
          }
          const away = [...step.given, ...step.gone];
          const left = withoutDocuments(secret, away);
          return {
            shop: withoutPapers(shop, away),
            secret: papers.length > 0 ? addPlundered(left, { id: recordId, at, papers }) : left,
            ...(moved.length > 0 ? { papers: moving(campaignId, moved, identity) } : {}),
          };
        },
        keys,
        identity,
      );
    } catch (err) {
      console.error('[shops] Handing out the papers of a shop failed:', err instanceof ContentRequestError ? err.status : 'unknown');
      step = { given: [], gone: [], left: open.map(({ id }) => id) };
    }
    const seen = new Set([...step.given, ...step.gone, ...step.left]);
    // The shop is gone
    if (seen.size === 0) step.left = open.map(({ id }) => id);
    result.given.push(...step.given);
    result.gone.push(...step.gone);
    result.left.push(...step.left);
    open = seen.size === 0 ? [] : open.filter(({ id }) => !seen.has(id));
  }
  return result;
}
