/**
 * Browser side of the inventory ledger (phase P2c): loading, opening and
 * recording changes. See inventory.ts for the content and
 * crypto/inventory.ts for the encryption.
 */
import { generateRawAesKey } from '../crypto/aes';
import { openInventoryChange, sealInventoryChange, unwrapInventoryKey, wrapInventoryKey } from '../crypto/inventory';
import type { Identity } from '../crypto/identity';
import type { CampaignKeys } from './keys';
import { INVENTORY_VERSION, changeAllowed, parseInventoryChange, toStoredChange, type InventoryChange } from './inventory';
import type { CurrencyBook } from './currency';
import type { InventoryEntryWrite, InventoryResponse, InventoryWrite, StoredInventoryEntry } from './inventoryWire';

export class InventoryError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const url = (campaignId: string) => `/api/campaigns/${campaignId}/inventory`;

async function request<T>(target: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(target, { ...init, headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...init.headers } });
  const body = (await response.json().catch(() => ({}))) as { error?: string } & T;
  if (!response.ok) throw new InventoryError(response.status, body.error ?? response.statusText);
  return body;
}

export function fetchInventory(campaignId: string, characterIds: readonly string[]): Promise<InventoryResponse> {
  return request<InventoryResponse>(`${url(campaignId)}?characters=${characterIds.join(',')}`);
}

export interface OpenedEntry {
  entry: StoredInventoryEntry;
  change: InventoryChange;
}

/** Who opens: DM roles with the DM keypair, owners with their identity */
export type InventoryReader = { kind: 'dm'; keys: CampaignKeys } | { kind: 'owner'; identity: Identity };

/**
 * Opens the entries the reader can open. Entries with a broken signature,
 * an unreadable key or content that doesn't match their character are
 * left out and counted in `unreadable`.
 */
export async function openInventory(
  campaignId: string,
  response: InventoryResponse,
  reader: InventoryReader,
): Promise<{ entries: OpenedEntry[]; unreadable: number }> {
  const opened: OpenedEntry[] = [];
  let unreadable = 0;
  for (const entry of response.entries) {
    const ctx = { campaignId, characterId: entry.characterId };
    const author = response.authors[entry.authorId];
    try {
      if (!author) throw new InventoryError(422, 'author-keys-missing');
      let key: Uint8Array;
      if (reader.kind === 'dm') {
        if (!reader.keys.dmKeypair || reader.keys.keys.dm?.version !== entry.dmKeyVersion) throw new InventoryError(409, 'dm-key-version');
        key = await unwrapInventoryKey(entry.dmWrappedKey, ctx, 'dm', entry.dmKeyVersion, reader.keys.dmKeypair.privateKeys);
      } else {
        key = await unwrapInventoryKey(entry.ownerWrappedKey, ctx, 'owner', entry.dmKeyVersion, reader.identity.privateKeys);
      }
      const change = parseInventoryChange(await openInventoryChange(key, ctx, entry.sealed, author));
      if (!change || change.characterId !== entry.characterId) throw new InventoryError(422, 'damaged');
      opened.push({ entry, change });
    } catch (err) {
      unreadable += 1;
      console.warn('[inventory] An entry could not be opened:', entry.id, err);
    }
  }
  return { entries: opened, unreadable };
}

/**
 * Changes that count, in the order they were made: applied entries; entries
 * the owner wrote only when they exchange coins at equal value.
 */
export const countingChanges = (entries: readonly OpenedEntry[], characterId: string, book: CurrencyBook): InventoryChange[] =>
  entries
    .filter((opened) => opened.entry.status === 'applied' && opened.entry.characterId === characterId && changeAllowed(opened.change, opened.entry.authorRole, book))
    .map((opened) => opened.change);

export type ChangeDraft = Omit<InventoryChange, 'v'>;

/**
 * DM roles: records one change per character (a distribution when there
 * are several). Every entry gets its own key, wrapped for the DM keypair
 * and the character's owner.
 */
export async function recordInventoryChanges(
  campaignId: string,
  keys: CampaignKeys,
  identity: Identity,
  owners: InventoryResponse['owners'],
  drafts: readonly ChangeDraft[],
  distributionId: string | null,
): Promise<string[]> {
  const dm = keys.keys.dm;
  if (!keys.dmKeypair || !dm) throw new InventoryError(409, 'dm-key-missing');
  const version = dm.version;
  const entries: InventoryEntryWrite[] = [];
  for (const draft of drafts) {
    const owner = owners[draft.characterId];
    if (!owner?.publicKeys) throw new InventoryError(409, 'owner-keys-missing');
    const change: InventoryChange = toStoredChange({ v: INVENTORY_VERSION, ...draft });
    if (!parseInventoryChange(change)) throw new InventoryError(400, 'invalid-change');
    const ctx = { campaignId, characterId: draft.characterId };
    const key = generateRawAesKey();
    const wraps = await wrapInventoryKey(key, ctx, version, keys.dmKeypair.publicKeys, owner.publicKeys);
    const sealed = await sealInventoryChange(key, ctx, change, identity.signingKeys);
    entries.push({ characterId: draft.characterId, dmKeyVersion: version, ...wraps, ...sealed });
  }
  const body: InventoryWrite = { distributionId, entries };
  const result = await request<{ ids: string[] }>(url(campaignId), { method: 'POST', body: JSON.stringify(body) });
  return result.ids;
}

/**
 * The owner exchanges coins of their own character within one currency.
 * The key is wrapped for the DM keypair (its public half, from the key
 * state) and for the owner.
 */
export async function recordOwnExchange(campaignId: string, keys: CampaignKeys, identity: Identity, draft: ChangeDraft): Promise<void> {
  const dmPublicKeys = keys.state.dmPublicKeys;
  const version = keys.state.versions.dm;
  if (!dmPublicKeys || !version) throw new InventoryError(409, 'dm-key-missing');
  const change: InventoryChange = toStoredChange({ v: INVENTORY_VERSION, ...draft, items: [], kind: 'exchange' });
  if (!parseInventoryChange(change)) throw new InventoryError(400, 'invalid-change');
  const ctx = { campaignId, characterId: draft.characterId };
  const key = generateRawAesKey();
  const wraps = await wrapInventoryKey(key, ctx, version, dmPublicKeys, identity.publicKeys);
  const sealed = await sealInventoryChange(key, ctx, change, identity.signingKeys);
  const body: InventoryWrite = { exchange: { characterId: draft.characterId, dmKeyVersion: version, ...wraps, ...sealed } };
  await request(url(campaignId), { method: 'POST', body: JSON.stringify(body) });
}
