/**
 * Browser side of the inventory ledger (phase P2c): loading, opening and
 * recording changes of characters and party storages. See inventory.ts for
 * the content and crypto/inventory.ts for the encryption.
 */
import { signerOf } from '../crypto/formerMembers';
import { ServerMessageError } from '../ui/serverMessage';
import { generateRawAesKey } from '../crypto/aes';
import { uuidV7 } from '../crypto/campaignContent';
import { InventoryCryptoError, inventoryHolder, sealInventoryChange, unwrapInventoryKey, wrapInventoryKeyFor, type InventoryContext } from '../crypto/inventory';
import { loadIdentityState, type Identity } from '../crypto/identity';
import { PaddingError } from '../crypto/padding';
import type { HybridPublicKeys } from '../crypto/types';
import { base64ByteLength } from '../characters/wire';
import { deriveDmKeypair, type DmKeypair } from '../crypto/campaignKeys';
import { cryptoMemoryStore } from '../crypto/memoryStore';
import { loadOlderCampaignKeys, type CampaignKeys } from './keys';
import type { PaperStep } from '../documents/handover';
import {
  INVENTORY_VERSION,
  applyInventoryChanges,
  changeAllowed,
  conditionMoveAllowed,
  holderKey,
  holdingsCover,
  parseInventoryChange,
  negateLine,
  sameLine,
  sumLines,
  toStoredChange,
  type GiftRef,
  type HeldItem,
  type Holdings,
  type CountedChange,
  type InventoryChange,
  type TransferLine,
} from './inventory';
import type { CurrencyBook } from './currency';
import type { CharacterSheet } from '../rules/srd521/types';
import { activeStages, defaultStage, type ConditionSettings } from '../items/conditions';
import { inventoryResponseWire, LOOT_DISTRIBUTED, MAX_FLAGGED_WRAPS, missingChestWrapsWire, missingWrapsWire, npcTakeWire, staleEntriesWire, STORAGE_CHANGED, TRADE_REFUSALS } from './inventoryWire';
import type { OpenProblem, OpenResult, OpenTask } from './inventoryOpen';
import { openTasks } from './inventoryWorkers';
import { fetchWire } from '../api/client';
import { isObject } from '../validate';
import { onForgetShared } from '../api/shared';
import { arr, bool, int, looseObject, nullable, str, type Parser } from '../api/wire';
import type {
  CharacterEntryWrite,
  ConditionChangeMode,
  InventoryEntryWrite,
  InventoryResponse,
  InventoryWrite,
  RequestDecision,
  StoredInventoryEntry,
  TransferKind,
} from './inventoryWire';

/** Largest stored entry (check constraint of campaign_inventory_entries) */
const ENTRY_BYTES_MAX = 65_536;
const TOO_LARGE = 'entry-too-large';

const NOBODY = 'party-without-members';
const NO_KEYS = 'party-without-keys';

/** A chest nobody could open: key of the text (`distribution`) that says why, or null for any other failure */
export function lockedChest(err: unknown): 'storageNoMembersError' | 'storageNoKeysError' | null {
  if (!(err instanceof InventoryError)) return null;
  return err.message === NOBODY ? 'storageNoMembersError' : err.message === NO_KEYS ? 'storageNoKeysError' : null;
}
/** Too many text items with long descriptions in one change */
export const isTooLarge = (err: unknown): boolean => err instanceof InventoryError && err.message === TOO_LARGE;

export class InventoryError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** The answer's `code`, where the route names one */
    readonly code: string | null = null,
  ) {
    super(message);
  }
}

/** A party storage is no longer at the number the request named (plan 06, section 5c) */
export const isStorageChanged = (err: unknown): boolean => err instanceof InventoryError && err.code === STORAGE_CHANGED;

/**
 * Sends something that takes from a party storage on top of the state it was
 * checked against. When the storage changed meanwhile, `again` reads and
 * checks anew and it is sent once more; a second refusal is thrown. False
 * when `again` finds that it can't go out any more (null).
 */
export async function sendOnTop<S>(state: S, send: (state: S) => Promise<unknown>, again: () => Promise<S | null>): Promise<boolean> {
  try {
    await send(state);
    return true;
  } catch (err) {
    if (!isStorageChanged(err)) throw err;
  }
  const next = await again();
  if (next === null) return false;
  await send(next);
  return true;
}

/** The server's answer to a decision that came too late: another device, or the member who asked, was first */
export const isAlreadyDecided = (err: unknown): boolean => err instanceof InventoryError && err.status === 404;

const url = (campaignId: string) => `/api/campaigns/${campaignId}/inventory`;

/** Refusals the pages tell apart */
const CODES = [STORAGE_CHANGED, LOOT_DISTRIBUTED, ...TRADE_REFUSALS] as const;

const request = <T>(target: string, init: RequestInit, parser: Parser<T>): Promise<T> =>
  fetchWire(target, init, parser, (status, message, body) => new InventoryError(status, message ?? String(status), isObject(body) ? (CODES.find((code) => code === body.code) ?? null) : null));

const done = looseObject({});

/** For what only one page sends (`distributionLoot.ts`) */
export const postInventory = (campaignId: string, body: InventoryWrite): Promise<unknown> => request(url(campaignId), { method: 'POST', body: JSON.stringify(body) }, done);

/** Refusals carry a localized reason (`REFUSED` in the route), which the member reads */
function withReason(err: unknown): never {
  if (err instanceof InventoryError && (err.status === 403 || err.status === 409)) throw new ServerMessageError(err.message, err.status);
  throw err;
}

const get = <T>(target: string, parser: Parser<T>): Promise<T> => request(target, {}, parser);

/** Entries of characters and party storages the caller may read */
export function fetchInventory(campaignId: string, characterIds: readonly string[], partyIds: readonly string[] = []): Promise<InventoryResponse> {
  // Nobody asked for: the route has no answer to that, and there is nothing to fetch
  if (characterIds.length === 0 && partyIds.length === 0) return Promise.resolve({ entries: [], authors: {}, owners: {}, members: {} });
  const params = new URLSearchParams();
  if (characterIds.length) params.set('characters', characterIds.join(','));
  if (partyIds.length) params.set('parties', partyIds.join(','));
  return get(`${url(campaignId)}?${params}`, inventoryResponseWire);
}

/** DM roles: open requests of the campaign (automatic shop booking) */
export const fetchPendingInventory = (campaignId: string): Promise<InventoryResponse> => get(`${url(campaignId)}?pending=1`, inventoryResponseWire);

/** DM roles: transfers waiting for a DM browser's check (audit WP-05c) */
export const fetchWaitingTransfers = (campaignId: string): Promise<InventoryResponse> => get(`${url(campaignId)}?checks=1`, inventoryResponseWire);

/** DM roles: every entry of the campaign (distribution history) */
export const fetchAllInventory = (campaignId: string): Promise<InventoryResponse> => get(`${url(campaignId)}?all=1`, inventoryResponseWire);

export interface OpenedEntry {
  entry: StoredInventoryEntry;
  change: InventoryChange;
}

/** Who opens: DM roles with the DM keypair, everyone else with their identity */
export type InventoryReader = { kind: 'dm'; keys: CampaignKeys } | { kind: 'owner'; identity: Identity };

/** Ledger key of a stored entry's holder: the character id, or `party:<id>` */
export const entryHolder = (entry: Pick<StoredInventoryEntry, 'characterId' | 'partyId'>): string =>
  entry.partyId ? inventoryHolder({ partyId: entry.partyId }) : (entry.characterId ?? '');
export const partyHolder = (partyId: string) => inventoryHolder({ partyId });

const contextOf = (campaignId: string, entry: Pick<StoredInventoryEntry, 'characterId' | 'partyId'>): InventoryContext => ({ campaignId, holder: entryHolder(entry) });

const openingKeys = (reader: InventoryReader) => (reader.kind === 'dm' ? reader.keys.dmKeypair?.privateKeys : reader.identity.privateKeys);

/** The entry's key as it is wrapped for this reader, or why there is none */
function wrapOf(entry: StoredInventoryEntry, reader: InventoryReader): Pick<OpenTask, 'recipient' | 'keyVersion' | 'wrappedKey'> | InventoryError {
  if (reader.kind === 'dm') {
    if (!reader.keys.dmKeypair || reader.keys.keys.dm?.version !== entry.dmKeyVersion) return new InventoryError(409, 'dm-key-version');
    return { recipient: 'dm', keyVersion: entry.dmKeyVersion, wrappedKey: entry.dmWrappedKey };
  }
  if (!entry.readerWrappedKey) return new InventoryError(409, 'no-key');
  return { recipient: entry.partyId ? { member: reader.identity.userId } : 'owner', keyVersion: entry.readerKeyVersion, wrappedKey: entry.readerWrappedKey };
}

/** What opening an entry needs, or why this reader can't try */
function taskOf(campaignId: string, response: InventoryResponse, entry: StoredInventoryEntry, reader: InventoryReader): OpenTask | InventoryError {
  const author = signerOf(entry.sealed.signature, response.authors[entry.authorId], entry.origin, { target: 'entry', id: entry.id, section: null, revision: null, authorRole: entry.authorRole, distributionId: entry.distributionId });
  if (!author) return new InventoryError(422, 'author-keys-missing');
  const wrap = wrapOf(entry, reader);
  return wrap instanceof InventoryError ? wrap : { ...wrap, ctx: contextOf(campaignId, entry), sealed: entry.sealed, author };
}

const olderDmKeypairs = new WeakMap<CampaignKeys, Map<number, Promise<DmKeypair | null>>>();

/** The DM keypair of an earlier version, from this member's own copy; null without one */
function olderDmKeypair(keys: CampaignKeys, version: number): Promise<DmKeypair | null> {
  const known = olderDmKeypairs.get(keys) ?? new Map<number, Promise<DmKeypair | null>>();
  olderDmKeypairs.set(keys, known);
  const open = async () => {
    const state = await loadIdentityState(cryptoMemoryStore.getUserId() ?? '');
    const key = state.state === 'unlocked' ? (await loadOlderCampaignKeys(keys.campaignId, state.identity)).get(`dm:${version}`) : undefined;
    return key ? deriveDmKeypair(key, keys.campaignId, version) : null;
  };
  const pair = known.get(version) ?? open();
  known.set(version, pair);
  return pair;
}

/**
 * The key of an entry, to wrap it for someone else. A DM role also opens what
 * is still wrapped for an earlier DM key: its reader may be gone and never
 * wrap it for the current one.
 */
async function entryKey(campaignId: string, entry: StoredInventoryEntry, reader: InventoryReader): Promise<Uint8Array> {
  if (reader.kind === 'dm' && reader.keys.dmKeypair && entry.dmKeyVersion < (reader.keys.keys.dm?.version ?? 0)) {
    const older = await olderDmKeypair(reader.keys, entry.dmKeyVersion);
    if (older) return unwrapInventoryKey(entry.dmWrappedKey, contextOf(campaignId, entry), 'dm', entry.dmKeyVersion, older.privateKeys);
  }
  const wrap = wrapOf(entry, reader);
  const privateKeys = openingKeys(reader);
  if (wrap instanceof InventoryError) throw wrap;
  if (!privateKeys) throw new InventoryError(409, 'no-key');
  return unwrapInventoryKey(wrap.wrappedKey, contextOf(campaignId, entry), wrap.recipient, wrap.keyVersion, privateKeys);
}

const DM_WRAP_BROKEN = 'dm-wrap-broken';

/**
 * A DM wrap at the current DM key version that doesn't open, or opens to a key
 * that doesn't decrypt the signed entry: a reader stored a wrong wrap (F-A5-3).
 * A broken signature is the author's fault and no new wrap would help.
 */
export const isBrokenDmWrap = (err: unknown): boolean =>
  (err instanceof InventoryError && err.message === DM_WRAP_BROKEN) || (err instanceof InventoryCryptoError && err.message === 'decrypt-failed');

/**
 * Why an entry stays closed: `waiting` until a reader wrapped it for the
 * current DM key, `unverified` while its author's keys are missing, `damaged`
 * when its signature or content is wrong, which no key changes, `unconfirmed`
 * when its author deleted their account and no DM confirmed it in time.
 */
export type UnreadState = 'waiting' | 'unverified' | 'damaged' | 'unconfirmed';

export interface UnreadEntry {
  entry: StoredInventoryEntry;
  state: UnreadState;
  /** Only of `unconfirmed`: what it says, for a DM who may vouch for it */
  change?: InventoryChange;
}

/** Entries that are left out until a DM vouches for them */
export const unconfirmedOf = (unread: readonly UnreadEntry[]): OpenedEntry[] => unread.flatMap(({ entry, change }) => (change ? [{ entry, change }] : []));

function unreadState(err: Error): UnreadState {
  if ((err instanceof InventoryCryptoError && err.message === 'signature-invalid') || (err instanceof InventoryError && err.message === 'damaged')) return 'damaged';
  return err instanceof InventoryError && err.message === 'author-keys-missing' ? 'unverified' : 'waiting';
}

/** `waiting`: opens by itself once it is wrapped for the current key; `lasting`: nothing will open it by itself */
export type UnreadOutlook = 'waiting' | 'lasting';

export const outlookOf = (unread: readonly UnreadEntry[]): UnreadOutlook => (unread.every(({ state }) => state === 'waiting') ? 'waiting' : 'lasting');

/**
 * Holders whose holdings can't be told because entries that may count stay
 * closed. No browser decides about their goods by itself until they open.
 */
export function incompleteHolders(unread: readonly UnreadEntry[]): Map<string, UnreadOutlook> {
  const holders = new Map<string, UnreadOutlook>();
  for (const item of unread) {
    if (item.entry.status !== 'applied' || item.entry.checkState === 'declined') continue;
    const holder = entryHolder(item.entry);
    if (holders.get(holder) !== 'lasting') holders.set(holder, outlookOf([item]));
  }
  return holders;
}

/** No wrap for this reader's key yet: another member's browser delivers it */
const lacksWrap = (err: unknown): boolean => err instanceof InventoryError && (err.message === 'dm-key-version' || err.message === 'no-key');

/** Entry ids this tab already reported as broken */
const reportedWraps = new Set<string>();

/**
 * Asks the readers of entries with a broken DM wrap for a new one: the server
 * lists them in their `inventory_dm_stale` again, and their browsers re-wrap
 * them on the next campaign load (`rewrapInventoryForDm`).
 */
function reportBrokenDmWraps(campaignId: string, entryIds: readonly string[]): void {
  const fresh = entryIds.filter((id) => !reportedWraps.has(id)).slice(0, MAX_FLAGGED_WRAPS);
  if (fresh.length === 0) return;
  for (const id of fresh) reportedWraps.add(id);
  const body: InventoryWrite = { flagDmWraps: { entryIds: fresh } };
  request(url(campaignId), { method: 'POST', body: JSON.stringify(body) }, looseObject({ flagged: int })).catch((err: unknown) => {
    for (const id of fresh) reportedWraps.delete(id);
    console.warn('[inventory] Reporting broken DM wraps failed:', err);
  });
}

/**
 * Entries this page opened (package S5): content never changes, so nobody
 * checks and decrypts it twice; what may change (status, decisions) is read
 * from the answer every time. `mark` ties the content to its signature,
 * holder and author. Gone with the keys.
 */
const openedChanges = new Map<string, { mark: string; change: Promise<InventoryChange> }>();
onForgetShared(() => openedChanges.clear());

/** The Ed25519 half of the signature names the content; copied, so the long text isn't kept */
function markOf({ ctx, author, sealed }: OpenTask): string {
  const by = 'origin' in author ? `${author.origin.messageHash}|${author.origin.signature?.slice(0, 88)}` : `${author.ed25519PublicKey}|${sealed.signature.slice(0, 88)}`;
  return [...`${ctx.holder}|${by}`].join('');
}

/** The error `openInventory` reports for what `openTasks` could not open */
function openError(problem: OpenProblem, reader: InventoryReader): Error {
  if (problem !== 'wrap') return new InventoryCryptoError(problem);
  return new InventoryError(422, reader.kind === 'dm' ? DM_WRAP_BROKEN : 'wrap-broken');
}

function changeOf(result: OpenResult, holder: string, reader: InventoryReader): InventoryChange {
  if (!result.ok) throw openError(result.problem, reader);
  const change = parseInventoryChange(result.value);
  if (!change || holderKey(change) !== holder) throw new InventoryError(422, 'damaged');
  return change;
}

/** The change of every entry, or why it doesn't open; entries another part of the page opens right now are waited for */
async function openChanges(campaignId: string, response: InventoryResponse, reader: InventoryReader): Promise<(InventoryChange | Error)[]> {
  const fresh: { task: OpenTask; key: string; mark: string }[] = [];
  const waiting = response.entries.map((entry): Promise<InventoryChange> | InventoryError | number => {
    const task = taskOf(campaignId, response, entry, reader);
    if (task instanceof InventoryError) return task;
    const key = `${campaignId}:${entry.id}`;
    const mark = markOf(task);
    const known = openedChanges.get(key);
    return known?.mark === mark ? known.change : fresh.push({ task, key, mark }) - 1;
  });
  const privateKeys = openingKeys(reader);
  const opening = fresh.length > 0 && privateKeys ? openTasks(fresh.map((item) => item.task), privateKeys) : Promise.resolve([]);
  const started = fresh.map(({ task, key, mark }, index) => {
    const change = opening.then((results) => changeOf(results[index], task.ctx.holder, reader));
    openedChanges.set(key, { mark, change });
    // A wrong wrap may be replaced, so only what opened is kept
    change.catch(() => {
      if (openedChanges.get(key)?.change === change) openedChanges.delete(key);
    });
    return change;
  });
  const settled = await Promise.allSettled(waiting.map((item) => (typeof item === 'number' ? started[item] : item instanceof InventoryError ? Promise.reject(item) : item)));
  return settled.map((item) => (item.status === 'fulfilled' ? item.value : item.reason instanceof Error ? item.reason : new InventoryError(422, 'damaged')));
}

/**
 * Opens the entries the reader can open. Entries with a broken signature,
 * an unreadable key or content that doesn't match their holder are left
 * out and counted in `unreadable`; `unreadableHolders` names their holders,
 * `damagedHolders` those of entries no new wrap will ever open, `unread`
 * says why each of them stays closed.
 * DM readers report entries whose DM wrap is broken, so the holder's
 * browser wraps them again. Changes are shared between callers: read only.
 */
export async function openInventory(
  campaignId: string,
  response: InventoryResponse,
  reader: InventoryReader,
): Promise<{ entries: OpenedEntry[]; unreadable: number; unreadableHolders: string[]; damagedHolders: string[]; unread: UnreadEntry[] }> {
  const opened: OpenedEntry[] = [];
  const unread: UnreadEntry[] = [];
  const holders = new Set<string>();
  const damaged = new Set<string>();
  const broken: string[] = [];
  const changes = await openChanges(campaignId, response, reader);
  response.entries.forEach((entry, index) => {
    const change = changes[index];
    // Anybody with access to the server could have made it: it doesn't count until a DM vouches for it
    if (!(change instanceof Error) && entry.sealed.signature === '' && entry.origin?.state === 'unconfirmed') {
      unread.push({ entry, state: 'unconfirmed', change });
      holders.add(entryHolder(entry));
      damaged.add(entryHolder(entry));
      return;
    }
    if (!(change instanceof Error)) {
      opened.push({ entry, change });
      return;
    }
    unread.push({ entry, state: unreadState(change) });
    holders.add(entryHolder(entry));
    if (reader.kind === 'dm' && isBrokenDmWrap(change)) broken.push(entry.id);
    else if (!lacksWrap(change)) damaged.add(entryHolder(entry));
    console.warn('[inventory] An entry could not be opened:', entry.id, change);
  });
  if (broken.length > 0) reportBrokenDmWraps(campaignId, broken);
  return { entries: opened, unreadable: unread.length, unreadableHolders: [...holders], damagedHolders: [...damaged], unread };
}

/** The storage side of the transfer an entry belongs to, if the reader can see it */
export const storageSideOf = (opened: OpenedEntry, all: readonly OpenedEntry[]): OpenedEntry | undefined =>
  opened.entry.distributionId ? all.find((other) => other.entry.distributionId === opened.entry.distributionId && other.entry.partyId && other.change.transfer) : undefined;

/** The other character's side of the trade an entry belongs to, if the reader can see it */
const tradeSideOf = (opened: OpenedEntry, all: readonly OpenedEntry[]): OpenedEntry | undefined =>
  opened.entry.distributionId
    ? all.find((other) => other !== opened && other.entry.distributionId === opened.entry.distributionId && other.entry.characterId && other.entry.characterId !== opened.entry.characterId)
    : undefined;

function sameTransfer(a: InventoryChange, b: InventoryChange): boolean {
  const left = Object.entries(a.transfer ?? {});
  const right = b.transfer ?? {};
  return left.length === Object.keys(right).length && left.every(([id, line]) => right[id] !== undefined && sameLine(line, right[id]));
}

/** Open trades of a character: offers it made or received that wait for the receiving side */
export const openTrades = (entries: readonly OpenedEntry[], characterId: string, book: CurrencyBook): OpenedEntry[] =>
  entries.filter((opened) => opened.entry.status === 'pending' && opened.entry.characterId === characterId && opened.change.kind === 'trade' && entryValid(opened, entries, book));

/** Offers waiting for an answer (gifts): open trades without negotiated offers */
export const openOffers = (entries: readonly OpenedEntry[], characterId: string, book: CurrencyBook): OpenedEntry[] =>
  openTrades(entries, characterId, book).filter((opened) => !opened.change.offers);

/** What a character has handed over in trades and deposits that no DM browser checked yet: gone once checked, so nobody promises it a second time */
export const awaitingCheck = (entries: readonly OpenedEntry[], characterId: string, book: CurrencyBook): InventoryChange[] =>
  entries
    .filter((opened) => opened.entry.characterId === characterId && opened.entry.status === 'applied' && opened.entry.checkState === 'waiting' && entryValid(opened, entries, book))
    .map(({ change }) => ({ ...change, coins: Object.fromEntries(Object.entries(change.coins).filter(([, count]) => count < 0)), items: change.items.filter((item) => item.quantity < 0) }));

/** Bookings of the same gift of the same character that weren't declined, the first one written first */
export function giftBookings(characterId: string, gift: GiftRef, all: readonly OpenedEntry[]): OpenedEntry[] {
  return all
    .filter(
      ({ entry, change }) =>
        entry.characterId === characterId &&
        entry.status === 'applied' &&
        entry.checkState !== 'declined' &&
        change.kind === 'gift' &&
        change.gift?.key === gift.key &&
        change.gift.level === gift.level,
    )
    .sort((a, b) => a.entry.createdAt.localeCompare(b.entry.createdAt) || a.entry.id.localeCompare(b.entry.id));
}

function firstGiftBooking(opened: OpenedEntry, all: readonly OpenedEntry[]): boolean {
  const { entry, change } = opened;
  if (!entry.characterId || !change.gift) return false;
  const first = giftBookings(entry.characterId, change.gift, [...all.filter((other) => other.entry.id !== entry.id), opened])[0];
  return first?.entry.id === entry.id;
}

/**
 * Whether an opened entry may count once applied: allowed for its author, and
 * matching its storage side. With `conditions` (the campaign's item condition
 * settings) owner condition entries also follow `conditionMoveAllowed`.
 */
export function entryValid(opened: OpenedEntry, all: readonly OpenedEntry[], book: CurrencyBook, conditions?: ConditionSettings | null): boolean {
  const { entry, change } = opened;
  if (!changeAllowed(change, entry.authorRole, book)) return false;
  if (conditions !== undefined && change.kind === 'condition' && entry.authorRole !== 'dm' && !conditionMoveAllowed(change, conditions, entry.decidedBy !== null)) return false;
  // A gift counts once per key and level: only the first booking that wasn't declined (phase M6)
  if (change.kind === 'gift' && change.gift) return firstGiftBooking(opened, all);
  // Both sides of a trade list the same lines and come from the same author (when the reader sees both)
  if (change.kind === 'trade') {
    const other = tradeSideOf(opened, all);
    return !other || (other.entry.authorId === entry.authorId && sameTransfer(change, other.change));
  }
  // A character side of a transfer must be what the storage side lists for it (when the reader sees it)
  if (entry.characterId && entry.authorRole !== 'dm' && change.kind !== 'exchange') {
    const storage = storageSideOf(opened, all);
    const line = storage?.change.transfer?.[entry.characterId];
    if (storage && (!line || !sameLine(change, line) || storage.entry.authorId !== entry.authorId)) return false;
  }
  return true;
}

/** Whether an opened entry counts; a transfer waiting for a DM browser's check doesn't yet (audit WP-05c) */
export const entryCounts = (opened: OpenedEntry, all: readonly OpenedEntry[], book: CurrencyBook, conditions: ConditionSettings | null): boolean =>
  opened.entry.status === 'applied' && opened.entry.checkState !== 'waiting' && entryValid(opened, all, book, conditions);

/**
 * Whether an entry carries a DM role's word: written by one, a condition
 * or shop request one decided (`decide_condition_request` and
 * `decide_shop_trade` let only DM roles decide; the shop automat checks the
 * holdings first), or a transfer a DM browser checked (`check_inventory_transfer`). Such entries count in full, so a booked shop trade always
 * matches the shop's stock and cash; the others count only when the holder
 * has what they take (`strict`), and so do exchanges of text items and
 * answers to requests.
 */
const dmBacked = ({ entry, change }: OpenedEntry): boolean =>
  entry.authorRole === 'dm' || entry.checkState === 'confirmed' || ((change.kind === 'condition' || change.kind === 'shop') && entry.decidedBy !== null);

/** Changes that count for a holder (character id or `party:<id>`), in the order they were made */
export const countingChanges = (entries: readonly OpenedEntry[], holder: string, book: CurrencyBook, conditions: ConditionSettings | null): CountedChange[] =>
  entries
    .filter((opened) => entryHolder(opened.entry) === holder && entryCounts(opened, entries, book, conditions))
    .map((opened) => (dmBacked(opened) && !['replace', 'answer'].includes(opened.change.kind ?? '') ? opened.change : { ...opened.change, strict: true }));

const NO_EQUIPMENT: CharacterSheet['equipment'] = { items: [], coins: 0 };

/**
 * What a holder holds: its starting equipment (characters) plus the changes
 * that count, under the campaign's item condition settings (stages of lines
 * without one, which condition entries count; see `applyInventoryChanges`).
 */
export function holdingsOf(
  entries: readonly OpenedEntry[],
  holder: string,
  book: CurrencyBook,
  base: CharacterSheet['equipment'] = NO_EQUIPMENT,
  conditions: ConditionSettings | null = null,
): Holdings {
  return applyInventoryChanges(base, countingChanges(entries, holder, book, conditions), book, defaultStage(activeStages(conditions))?.id ?? null);
}

export type ChangeDraft = Omit<InventoryChange, 'v'>;
export type Recipients = Pick<InventoryResponse, 'owners' | 'members' | 'storageChanges'>;

/** Public DM key to wrap for: the keypair (DM roles) or the key state (members) */
function dmWrapTarget(keys: CampaignKeys): { version: number; publicKeys: HybridPublicKeys } {
  if (keys.dmKeypair && keys.keys.dm) return { version: keys.keys.dm.version, publicKeys: keys.dmKeypair.publicKeys };
  const publicKeys = keys.state.dmPublicKeys;
  const version = keys.state.versions.dm;
  if (!publicKeys || !version) throw new InventoryError(409, 'dm-key-missing');
  return { version, publicKeys };
}

/** Seals a draft for its holder: the DM key plus the owner, or every member of the party */
export async function sealDraft(campaignId: string, keys: CampaignKeys, identity: Identity, recipients: Recipients, draft: ChangeDraft): Promise<InventoryEntryWrite> {
  const change = toStoredChange({ v: INVENTORY_VERSION, ...draft } as InventoryChange);
  if (!parseInventoryChange(change)) throw new InventoryError(400, 'invalid-change');
  const dm = dmWrapTarget(keys);
  const ctx: InventoryContext = { campaignId, holder: holderKey(change) };
  const key = generateRawAesKey();
  const dmWrappedKey = await wrapInventoryKeyFor(key, ctx, 'dm', dm.version, dm.publicKeys);
  const sealed = await sealInventoryChange(key, ctx, change, identity.signingKeys).catch((err: unknown) => {
    throw err instanceof PaddingError ? new InventoryError(413, TOO_LARGE) : err;
  });
  if (base64ByteLength(sealed.ciphertext, ENTRY_BYTES_MAX) === null) throw new InventoryError(413, TOO_LARGE);
  const base = { dmKeyVersion: dm.version, dmWrappedKey, ...sealed };
  if (change.partyId) {
    const wrapped: { userId: string; wrappedKey: string }[] = [];
    const members = recipients.members[change.partyId] ?? [];
    for (const member of members) {
      if (!member.publicKeys) continue;
      wrapped.push({ userId: member.id, wrappedKey: await wrapInventoryKeyFor(key, ctx, { member: member.id }, dm.version, member.publicKeys) });
    }
    // Entries of a chest are read through their recipients: without one it would be lost, for DMs too
    if (wrapped.length === 0) throw new InventoryError(409, members.length === 0 ? NOBODY : NO_KEYS);
    return { ...base, partyId: change.partyId, recipients: wrapped };
  }
  const characterId = change.characterId ?? '';
  const owner = recipients.owners[characterId];
  if (!owner?.publicKeys) throw new InventoryError(409, 'owner-keys-missing');
  return { ...base, characterId, ownerWrappedKey: await wrapInventoryKeyFor(key, ctx, 'owner', dm.version, owner.publicKeys) };
}

/** DM roles: an entry for one character, sealed but not stored; `recipients` holds the keys of its owner */
export async function sealCharacterEntry(campaignId: string, keys: CampaignKeys, identity: Identity, recipients: Recipients, draft: ChangeDraft): Promise<CharacterEntryWrite> {
  if (!keys.dmKeypair) throw new InventoryError(409, 'dm-key-missing');
  const entry = await sealDraft(campaignId, keys, identity, recipients, draft);
  if (!('characterId' in entry)) throw new InventoryError(400, 'invalid-change');
  return entry;
}

/** The party storages the drafts take something from, with the numbers they were read at */
function seenStorages(drafts: readonly ChangeDraft[], numbers: InventoryResponse['storageChanges']): Record<string, number> {
  const seen: Record<string, number> = {};
  for (const { partyId, coins, items } of drafts) {
    if (!partyId || !(Object.values(coins).some((count) => count < 0) || items.some((item) => item.quantity < 0))) continue;
    const number = numbers?.[partyId];
    if (number !== undefined) seen[partyId] = number;
  }
  return seen;
}

/** Whether a party storage holds everything the drafts take from it */
export function storageCovers(entries: readonly OpenedEntry[], partyId: string, taken: readonly TransferLine[], book: CurrencyBook, conditions: ConditionSettings | null): boolean {
  const holdings = holdingsOf(entries, partyHolder(partyId), book, undefined, conditions);
  const change: InventoryChange = { v: INVENTORY_VERSION, id: '', partyId, ...negateLine(sumLines(taken)), reason: '' };
  return holdingsCover(holdings, change, defaultStage(activeStages(conditions))?.id ?? null);
}

/**
 * DM roles: records one change per holder (a distribution when there are
 * several). Every entry gets its own key, wrapped for the DM keypair and
 * the character's owner or the party's members. What takes from a party
 * storage goes out only while the storage stands as `recipients` was read
 * (`isStorageChanged`, `sendOnTop`).
 */
export async function recordInventoryChanges(
  campaignId: string,
  keys: CampaignKeys,
  identity: Identity,
  recipients: Recipients,
  drafts: readonly ChangeDraft[],
  distributionId: string | null,
): Promise<string[]> {
  if (!keys.dmKeypair) throw new InventoryError(409, 'dm-key-missing');
  const entries = await Promise.all(drafts.map((draft) => sealDraft(campaignId, keys, identity, recipients, draft)));
  const seen = seenStorages(drafts, recipients.storageChanges);
  const body: InventoryWrite = { distributionId, entries, ...(Object.keys(seen).length > 0 ? { seen } : {}) };
  const result = await request(url(campaignId), { method: 'POST', body: JSON.stringify(body) }, looseObject({ ids: arr(str) }));
  return result.ids;
}

/** The owner exchanges coins of their own character within one currency */
export async function recordOwnExchange(campaignId: string, keys: CampaignKeys, identity: Identity, draft: ChangeDraft): Promise<void> {
  if (!draft.characterId) throw new InventoryError(400, 'invalid-change');
  const recipients: Recipients = { members: {}, owners: { [draft.characterId]: { id: identity.userId, publicKeys: identity.publicKeys } } };
  const entry = await sealDraft(campaignId, keys, identity, recipients, { ...draft, items: [], kind: 'exchange' });
  if (!('characterId' in entry)) throw new InventoryError(400, 'invalid-change');
  const body: InventoryWrite = { exchange: entry };
  await request(url(campaignId), { method: 'POST', body: JSON.stringify(body) }, done);
}

/** The owner takes back an own entry written in the last 15 minutes (use, exchange, wear); a refusal says why */
export async function undoOwnEntry(campaignId: string, entryId: string): Promise<void> {
  const body: InventoryWrite = { undo: entryId };
  await request(url(campaignId), { method: 'POST', body: JSON.stringify(body) }, done).catch(withReason);
}

/** The owner uses up consumables of their own character (`items` with negative counts); returns the entry id */
export async function recordOwnUse(campaignId: string, keys: CampaignKeys, identity: Identity, draft: ChangeDraft): Promise<string | null> {
  if (!draft.characterId) throw new InventoryError(400, 'invalid-change');
  const recipients: Recipients = { members: {}, owners: { [draft.characterId]: { id: identity.userId, publicKeys: identity.publicKeys } } };
  const entry = await sealDraft(campaignId, keys, identity, recipients, { ...draft, coins: {}, kind: 'use' });
  if (!('characterId' in entry)) throw new InventoryError(400, 'invalid-change');
  const body: InventoryWrite = { use: entry };
  const result = await request(url(campaignId), { method: 'POST', body: JSON.stringify(body) }, looseObject({}, { ids: arr(str) }));
  return result.ids?.[0] ?? null;
}

/** The owner picks up ammunition their own character shot (`items` with positive counts); returns the entry id */
export async function recordOwnRecovery(campaignId: string, keys: CampaignKeys, identity: Identity, draft: ChangeDraft): Promise<string | null> {
  if (!draft.characterId) throw new InventoryError(400, 'invalid-change');
  const recipients: Recipients = { members: {}, owners: { [draft.characterId]: { id: identity.userId, publicKeys: identity.publicKeys } } };
  const entry = await sealDraft(campaignId, keys, identity, recipients, { ...draft, coins: {}, kind: 'recover' });
  if (!('characterId' in entry)) throw new InventoryError(400, 'invalid-change');
  const body: InventoryWrite = { recover: entry };
  const result = await request(url(campaignId), { method: 'POST', body: JSON.stringify(body) }, looseObject({}, { ids: arr(str) }));
  return result.ids?.[0] ?? null;
}

/** The owner writes down, renames or recounts text items (names only) of their own character; returns the entry id */
export async function recordOwnText(campaignId: string, keys: CampaignKeys, identity: Identity, draft: ChangeDraft): Promise<string | null> {
  if (!draft.characterId) throw new InventoryError(400, 'invalid-change');
  const recipients: Recipients = { members: {}, owners: { [draft.characterId]: { id: identity.userId, publicKeys: identity.publicKeys } } };
  const entry = await sealDraft(campaignId, keys, identity, recipients, { ...draft, coins: {}, kind: 'text' });
  if (!('characterId' in entry)) throw new InventoryError(400, 'invalid-change');
  const body: InventoryWrite = { text: entry };
  const result = await request(url(campaignId), { method: 'POST', body: JSON.stringify(body) }, looseObject({}, { ids: arr(str) }));
  return result.ids?.[0] ?? null;
}

/** The owner asks a DM role for an item (kind 'ask'); a refusal says why (too many open, switched off) */
export async function recordItemRequest(campaignId: string, keys: CampaignKeys, identity: Identity, draft: ChangeDraft): Promise<void> {
  if (!draft.characterId || draft.kind !== 'ask') throw new InventoryError(400, 'invalid-change');
  const recipients: Recipients = { members: {}, owners: { [draft.characterId]: { id: identity.userId, publicKeys: identity.publicKeys } } };
  const entry = await sealDraft(campaignId, keys, identity, recipients, draft);
  if (!('characterId' in entry)) throw new InventoryError(400, 'invalid-change');
  const body: InventoryWrite = { askItem: entry };
  await request(url(campaignId), { method: 'POST', body: JSON.stringify(body) }, done).catch(withReason);
}

/** DM roles close a request with their answer (kind 'answer'), both in one step; 404 when it is no longer open */
export async function decideItemRequest(campaignId: string, keys: CampaignKeys, identity: Identity, recipients: Recipients, distributionId: string, draft: ChangeDraft): Promise<void> {
  if (!keys.dmKeypair) throw new InventoryError(409, 'dm-key-missing');
  const answer = await sealDraft(campaignId, keys, identity, recipients, draft);
  if (!('characterId' in answer) || draft.kind !== 'answer') throw new InventoryError(400, 'invalid-change');
  const body: InventoryWrite = { decideItem: { distributionId, decision: draft.items.length > 0 ? 'applied' : 'declined', answer } };
  await request(url(campaignId), { method: 'POST', body: JSON.stringify(body) }, done);
}

/** The member who asked takes the request back */
export async function withdrawItemRequest(campaignId: string, distributionId: string): Promise<void> {
  const body: InventoryWrite = { decideItem: { distributionId, decision: 'withdrawn' } };
  await request(url(campaignId), { method: 'POST', body: JSON.stringify(body) }, done);
}

/**
 * The owner books a gift of a homebrew grant (phase M6): coins and items
 * the approved build owes for a level. It waits until a DM browser checked
 * it (`processTransferChecks`).
 */
export async function recordOwnGift(campaignId: string, keys: CampaignKeys, identity: Identity, draft: ChangeDraft & { gift: GiftRef }): Promise<void> {
  if (!draft.characterId) throw new InventoryError(400, 'invalid-change');
  const recipients: Recipients = { members: {}, owners: { [draft.characterId]: { id: identity.userId, publicKeys: identity.publicKeys } } };
  const entry = await sealDraft(campaignId, keys, identity, recipients, { ...draft, kind: 'gift' });
  if (!('characterId' in entry)) throw new InventoryError(400, 'invalid-change');
  const body: InventoryWrite = { gift: entry };
  await request(url(campaignId), { method: 'POST', body: JSON.stringify(body) }, looseObject({}, { ids: arr(str) }));
}

/**
 * The owner moves own items to another condition stage (phase L2, L3).
 * `wear` and `repair` count at once (automatic wear); `request` waits for a
 * DM role. Returns the distribution id of a request.
 */
export async function recordOwnConditionChange(
  campaignId: string,
  keys: CampaignKeys,
  identity: Identity,
  draft: ChangeDraft,
  mode: ConditionChangeMode,
): Promise<string | null> {
  if (!draft.characterId) throw new InventoryError(400, 'invalid-change');
  const recipients: Recipients = { members: {}, owners: { [draft.characterId]: { id: identity.userId, publicKeys: identity.publicKeys } } };
  const entry = await sealDraft(campaignId, keys, identity, recipients, { ...draft, kind: 'condition' });
  if (!('characterId' in entry)) throw new InventoryError(400, 'invalid-change');
  const body: InventoryWrite = { condition: { mode, entry } };
  const result = await request(url(campaignId), { method: 'POST', body: JSON.stringify(body) }, looseObject({ distributionId: nullable(str) }));
  return result.distributionId;
}

/** DM roles confirm or decline a waiting transfer (audit WP-05c); false when another browser decided it first */
export async function checkTransfer(campaignId: string, distributionId: string, confirmed: boolean, papers?: PaperStep[]): Promise<boolean> {
  const body: InventoryWrite = { checkTransfer: { distributionId, confirmed, ...(papers ? { papers } : {}) } };
  const result = await request(url(campaignId), { method: 'POST', body: JSON.stringify(body) }, looseObject({}, { decided: bool }));
  return result.decided === true;
}

export async function decideConditionRequest(campaignId: string, distributionId: string, decision: RequestDecision): Promise<void> {
  const body: InventoryWrite = { decideCondition: { distributionId, decision } };
  await request(url(campaignId), { method: 'POST', body: JSON.stringify(body) }, done);
}

/**
 * The owner asks to buy or sell in a shop (phase H): a pending entry of kind
 * 'shop' that an open DM browser checks and books. Returns the distribution id.
 */
export async function recordShopRequest(campaignId: string, keys: CampaignKeys, identity: Identity, shopId: string, draft: ChangeDraft): Promise<string | null> {
  if (!draft.characterId || draft.kind !== 'shop') throw new InventoryError(400, 'invalid-change');
  const recipients: Recipients = { members: {}, owners: { [draft.characterId]: { id: identity.userId, publicKeys: identity.publicKeys } } };
  const entry = await sealDraft(campaignId, keys, identity, recipients, draft);
  if (!('characterId' in entry)) throw new InventoryError(400, 'invalid-change');
  const body: InventoryWrite = { shopRequest: { shopId, entry } };
  const result = await request(url(campaignId), { method: 'POST', body: JSON.stringify(body) }, looseObject({ distributionId: nullable(str) }));
  return result.distributionId;
}

export async function decideShopRequest(campaignId: string, distributionId: string, decision: RequestDecision): Promise<void> {
  const body: InventoryWrite = { decideShop: { distributionId, decision } };
  await request(url(campaignId), { method: 'POST', body: JSON.stringify(body) }, done);
}

/** Open shop requests among opened entries */
export const openShopRequests = (entries: readonly OpenedEntry[], book: CurrencyBook): OpenedEntry[] =>
  entries.filter((opened) => opened.entry.status === 'pending' && opened.change.kind === 'shop' && opened.entry.distributionId !== null && entryValid(opened, entries, book));

/** What a character sells in orders that wait: still in its inventory, but on its way out */
export const orderedItems = (entries: readonly OpenedEntry[], characterId: string, book: CurrencyBook): HeldItem[] =>
  openShopRequests(entries, book).flatMap(({ entry, change }) => (entry.characterId === characterId ? (change.shop?.order.sell ?? []) : []));

/** Open repair requests among opened entries (owner entries of kind `condition` waiting for a DM role) */
export const openConditionRequests = (entries: readonly OpenedEntry[], book: CurrencyBook): OpenedEntry[] =>
  entries.filter((opened) => opened.entry.status === 'pending' && opened.change.kind === 'condition' && opened.entry.distributionId !== null && entryValid(opened, entries, book));

/** One character's side of a transfer */
export interface TransferPart {
  characterId: string;
  coins: InventoryChange['coins'];
  items: InventoryChange['items'];
}

/**
 * A transfer between a party storage and member characters: a member's
 * deposit or withdrawal request, or the leader handing out. The storage
 * side moves the opposite and lists the characters' lines. A leader hands
 * out only on top of the storage as `recipients` was read, and never without
 * its number: then keys are missing and the storage isn't known. `idOf` names
 * each holder's change, so one sent again counts once. Returns the
 * distribution id.
 */
export async function recordPartyTransfer(
  campaignId: string,
  keys: CampaignKeys,
  identity: Identity,
  recipients: Recipients,
  partyId: string,
  kind: TransferKind,
  parts: readonly TransferPart[],
  reason: string,
  idOf: (holder: string) => string = () => uuidV7(),
): Promise<string> {
  const seen = kind === 'leader' ? recipients.storageChanges?.[partyId] : undefined;
  if (kind === 'leader' && seen === undefined) throw new InventoryError(409, 'storage-incomplete');
  const total = sumLines(parts);
  const storage: ChangeDraft = {
    id: idOf(partyHolder(partyId)),
    partyId,
    coins: Object.fromEntries(Object.entries(total.coins).map(([coin, count]) => [coin, -count])),
    items: total.items.map((item) => ({ ...item, quantity: -item.quantity })),
    reason,
    kind,
    transfer: Object.fromEntries(parts.map((part) => [part.characterId, { coins: part.coins, items: part.items }])),
  };
  const characters: ChangeDraft[] = parts.map((part) => ({ id: idOf(part.characterId), characterId: part.characterId, coins: part.coins, items: part.items, reason, kind }));
  const entries = await Promise.all([storage, ...characters].map((draft) => sealDraft(campaignId, keys, identity, recipients, draft)));
  const body: InventoryWrite = { transfer: { partyId, kind, entries, ...(seen !== undefined ? { seen } : {}) } };
  const result = await request(url(campaignId), { method: 'POST', body: JSON.stringify(body) }, looseObject({ distributionId: str }));
  return result.distributionId;
}

/** A DM role or the leader approves a withdrawal, on top of the storage at the number `seen` */
export async function approvePartyRequest(campaignId: string, distributionId: string, seen: number): Promise<void> {
  const body: InventoryWrite = { decide: { distributionId, decision: 'applied', seen } };
  await request(url(campaignId), { method: 'POST', body: JSON.stringify(body) }, done);
}

/** A DM role or the leader declines a withdrawal; the member who asked may withdraw it */
export async function decidePartyRequest(campaignId: string, distributionId: string, decision: Exclude<RequestDecision, 'applied'>): Promise<void> {
  const body: InventoryWrite = { decide: { distributionId, decision } };
  await request(url(campaignId), { method: 'POST', body: JSON.stringify(body) }, done);
}

/**
 * Offers coins and items from one character to another, optionally for
 * coins in return. `give` and `ask` hold positive counts. Both sides get an
 * entry listing both lines; the receiving side confirms. Returns the
 * distribution id.
 */
export async function recordCharacterTrade(
  campaignId: string,
  keys: CampaignKeys,
  identity: Identity,
  recipients: Recipients,
  fromId: string,
  toId: string,
  give: TransferLine,
  ask: TransferLine,
  reason: string,
): Promise<string> {
  const entries = await sealTradePair(campaignId, keys, identity, recipients, fromId, toId, give, ask, reason, false);
  const body: InventoryWrite = { trade: { fromId, toId, entries } };
  const result = await request(url(campaignId), { method: 'POST', body: JSON.stringify(body) }, looseObject({ distributionId: str }));
  return result.distributionId;
}

/**
 * Seals both sides of a trade: `fromGives` and `toGives` hold positive
 * counts. Each character gets an entry listing both net lines; with
 * `withOffers` (negotiations) also what each side put on the table.
 */
export async function sealTradePair(
  campaignId: string,
  keys: CampaignKeys,
  identity: Identity,
  recipients: Recipients,
  fromId: string,
  toId: string,
  fromGives: TransferLine,
  toGives: TransferLine,
  reason: string,
  withOffers: boolean,
): Promise<CharacterEntryWrite[]> {
  const fromLine = sumLines([negateLine(fromGives), toGives]);
  const toLine = sumLines([fromGives, negateLine(toGives)]);
  const transfer = { [fromId]: fromLine, [toId]: toLine };
  const offers = withOffers ? { offers: { [fromId]: sumLines([fromGives]), [toId]: sumLines([toGives]) } } : {};
  const drafts: ChangeDraft[] = [
    { id: uuidV7(), characterId: fromId, ...fromLine, reason, kind: 'trade', transfer, ...offers },
    { id: uuidV7(), characterId: toId, ...toLine, reason, kind: 'trade', transfer, ...offers },
  ];
  const entries = await Promise.all(drafts.map((draft) => sealDraft(campaignId, keys, identity, recipients, draft)));
  return entries.filter((entry): entry is CharacterEntryWrite => 'characterId' in entry);
}

/** The receiving side accepts or declines an offer; the member who offered may withdraw it */
export async function decideCharacterTrade(campaignId: string, distributionId: string, decision: RequestDecision): Promise<void> {
  const body: InventoryWrite = { decideTrade: { distributionId, decision } };
  await request(url(campaignId), { method: 'POST', body: JSON.stringify(body) }, done);
}

/** So many missing keys the server lists at most per party */
const MISSING_LISTED = 500;

/**
 * Whether the storage of a party holds entries this member has no key for
 * yet. The ledger leaves such entries out, so what it adds up to would be
 * wrong and nothing else tells. Ask first and read the ledger afterwards:
 * keys that arrive in between then only make this answer too careful.
 */
export async function lacksChestKeys(campaignId: string, partyId: string, userId: string): Promise<boolean> {
  const { missing } = await get(`${url(campaignId)}?missing=${partyId}`, missingWrapsWire);
  // A full list may have left this member out
  return missing.length >= MISSING_LISTED || missing.some((row) => row.userId === userId);
}

/** One round for one party; returns the number of keys shared */
async function shareChest(campaignId: string, partyId: string, reader: InventoryReader, missing: readonly { entryId: string; userId: string }[]): Promise<number> {
  const response = await fetchInventory(campaignId, [], [partyId]);
  const members = new Map((response.members[partyId] ?? []).map((member) => [member.id, member.publicKeys]));
  const entries = new Map(response.entries.map((entry) => [entry.id, entry]));
  const rows: { entryId: string; userId: string; wrappedKey: string }[] = [];
  for (const { entryId, userId } of missing) {
    const entry = entries.get(entryId);
    const publicKeys = members.get(userId);
    if (!entry || !publicKeys) continue;
    try {
      const key = await entryKey(campaignId, entry, reader);
      rows.push({ entryId, userId, wrappedKey: await wrapInventoryKeyFor(key, contextOf(campaignId, entry), { member: userId }, entry.readerKeyVersion, publicKeys) });
    } catch (err) {
      console.warn('[inventory] Sharing an entry failed:', entryId, err);
    }
  }
  if (rows.length === 0) return 0;
  const body: InventoryWrite = { share: { partyId, rows } };
  const result = await request(url(campaignId), { method: 'POST', body: JSON.stringify(body) }, looseObject({ shared: int }));
  return result.shared;
}

/**
 * Wraps the entries of every party storage this reader can open for members
 * who joined later. Returns the number of keys shared.
 */
export async function shareWithNewMembers(campaignId: string, reader: InventoryReader, userId: string): Promise<number> {
  let total = 0;
  // The server lists a part at a time; stops when nothing is left or a round makes no progress
  for (let round = 0; round < 20; round++) {
    const { missing } = await get(`${url(campaignId)}?missing=all`, missingChestWrapsWire);
    // Members can't help themselves to what they have no key for
    const open = reader.kind === 'dm' ? missing : missing.filter((row) => row.userId !== userId);
    let shared = 0;
    for (const partyId of new Set(open.map((row) => row.partyId))) {
      try {
        shared += await shareChest(campaignId, partyId, reader, open.filter((row) => row.partyId === partyId));
      } catch (err) {
        // The other parties still get theirs
        console.warn('[inventory] Sharing a party storage failed:', err);
      }
    }
    total += shared;
    if (shared === 0 || missing.length < MISSING_LISTED) break;
  }
  return total;
}

/**
 * DM roles: wraps the entries of an NPC for its current reader (the member
 * it is assigned to, or its owner) after the assignment changed. Returns
 * the number of entries shared.
 */
export async function shareNpcEntries(
  campaignId: string,
  characterId: string,
  keys: CampaignKeys,
  readerKeys: HybridPublicKeys,
): Promise<number> {
  const { missing } = await get(`${url(campaignId)}?npcMissing=${characterId}`, missingWrapsWire);
  if (missing.length === 0) return 0;
  const response = await fetchInventory(campaignId, [characterId]);
  const rows: { entryId: string; wrappedKey: string }[] = [];
  for (const { entryId } of missing) {
    const entry = response.entries.find((candidate) => candidate.id === entryId);
    if (!entry) continue;
    try {
      const key = await entryKey(campaignId, entry, { kind: 'dm', keys });
      rows.push({ entryId, wrappedKey: await wrapInventoryKeyFor(key, contextOf(campaignId, entry), 'owner', entry.readerKeyVersion, readerKeys) });
    } catch (err) {
      console.warn('[inventory] Sharing an NPC entry failed:', entryId, err);
    }
  }
  if (rows.length === 0) return 0;
  const body: InventoryWrite = { shareNpc: { characterId, rows } };
  const result = await request(url(campaignId), { method: 'POST', body: JSON.stringify(body) }, looseObject({ shared: int }));
  return result.shared;
}

/**
 * DM roles handing their own character over (characters/handover.ts): the
 * key of every entry the character holds, wrapped for the new owner. The
 * database function checks that none is missing.
 */
export async function shareCharacterEntriesWith(
  campaignId: string,
  characterId: string,
  keys: CampaignKeys,
  readerKeys: HybridPublicKeys,
): Promise<{ entryId: string; wrappedKey: string }[]> {
  const response = await fetchInventory(campaignId, [characterId]);
  const rows: { entryId: string; wrappedKey: string }[] = [];
  for (const entry of response.entries) {
    if (entry.characterId !== characterId) continue;
    const key = await entryKey(campaignId, entry, { kind: 'dm', keys });
    rows.push({ entryId: entry.id, wrappedKey: await wrapInventoryKeyFor(key, contextOf(campaignId, entry), 'owner', entry.readerKeyVersion, readerKeys) });
  }
  return rows;
}

/**
 * DM roles: an NPC whose DM left or deleted their account belongs to this
 * member now, and what it carries was wrapped for whoever had it before.
 */
async function takeNpcEntries(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<void> {
  // A part at a time; stops when nothing is left or a round makes no progress
  for (let round = 0; round < 20; round++) {
    const { missing } = await get(`${url(campaignId)}?npcTake=1`, npcTakeWire);
    let shared = 0;
    for (const characterId of new Set(missing.map((row) => row.characterId))) shared += await shareNpcEntries(campaignId, characterId, keys, identity.publicKeys);
    if (shared === 0 || missing.length < 500) return;
  }
}

/**
 * After a DM key rotation, wraps the entries this member reads for the
 * current DM key, so DM roles can open them again. Runs in every member's
 * browser; the readers' own wraps stay as they are. Returns the number of
 * entries re-wrapped.
 */
export async function rewrapInventoryForDm(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<number> {
  const dmVersion = keys.state.versions.dm;
  const dmPublicKeys = keys.state.dmPublicKeys;
  if (!dmVersion || !dmPublicKeys) return 0;
  // First, so these are wrapped for the DM key below as well
  if (keys.dmKeypair) await takeNpcEntries(campaignId, keys, identity).catch((err: unknown) => console.warn('[inventory] Taking over the goods of NPCs failed:', err));
  let total = 0;
  // Up to 200 per round; stops when nothing is left or a round makes no progress
  for (let round = 0; round < 50; round++) {
    const { stale } = await get(`${url(campaignId)}?dmStale=1`, staleEntriesWire);
    if (stale.length === 0) break;
    const rows: { entryId: string; wrappedKey: string }[] = [];
    for (const item of stale) {
      const ctx = contextOf(campaignId, item);
      try {
        const recipient = item.partyId ? { member: identity.userId } : ('owner' as const);
        const key = await unwrapInventoryKey(item.wrappedKey, ctx, recipient, item.readerKeyVersion, identity.privateKeys);
        rows.push({ entryId: item.entryId, wrappedKey: await wrapInventoryKeyFor(key, ctx, 'dm', dmVersion, dmPublicKeys) });
      } catch (err) {
        console.warn('[inventory] Re-wrapping an entry for the DM key failed:', item.entryId, err);
      }
    }
    if (rows.length === 0) break;
    const body: InventoryWrite = { rewrapDm: { dmKeyVersion: dmVersion, rows } };
    const result = await request(url(campaignId), { method: 'POST', body: JSON.stringify(body) }, looseObject({ rewrapped: int }));
    total += result.rewrapped;
    if (result.rewrapped === 0 || stale.length < 200) break;
  }
  return total;
}

/** DM roles: how many requests for items are open in the campaign */
export async function fetchOpenItemRequests(campaignId: string): Promise<number> {
  return (await get(`${url(campaignId)}?asked=1`, looseObject({ open: int }))).open;
}
