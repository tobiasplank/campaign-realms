/**
 * Work in the background after a key change: entries of the inventory wrapped
 * for the current DM key, and what NPCs carry whose DM or player left (phase
 * P2e; supabase/migrations/20270102120000_npc_goods.sql). Apart from
 * `inventoryStore.ts`, because no page needs it to start.
 */
import { int, looseObject } from '../api/wire';
import { deriveDmKeypair, type DmKeypair } from '../crypto/campaignKeys';
import { loadIdentityState, type Identity } from '../crypto/identity';
import { unwrapInventoryKey, wrapInventoryKeyFor } from '../crypto/inventory';
import { cryptoMemoryStore } from '../crypto/memoryStore';
import { getInventory, inventoryContextOf, inventoryUrl, requestInventory, shareNpcEntries } from './inventoryStore';
import { npcTakeWire, staleEntriesWire, type InventoryWrite } from './inventoryWire';
import { loadOlderCampaignKeys, type CampaignKeys } from './keys';

const olderDmKeypairs = new WeakMap<CampaignKeys, Map<number, Promise<DmKeypair | null>>>();

/** The DM keypair of an earlier version, from this member's own copy; null without one */
export function olderDmKeypair(keys: CampaignKeys, version: number): Promise<DmKeypair | null> {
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
 * DM roles: an NPC whose DM or player left belongs to this member now, and
 * what it carries was wrapped for whoever had it before. Entries whose DM key
 * this member has no copy of wait without a request for each NPC.
 */
async function takeNpcEntries(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<void> {
  // A part at a time; stops when nothing is left or a round makes no progress
  for (let round = 0; round < 20; round++) {
    const { missing } = await getInventory(`${inventoryUrl(campaignId)}?npcTake=1`, npcTakeWire);
    let shared = 0;
    const opens = new Set<string>();
    for (const { characterId, dmKeyVersion } of missing) {
      if (dmKeyVersion === keys.keys.dm?.version || (await olderDmKeypair(keys, dmKeyVersion))) opens.add(characterId);
    }
    for (const characterId of opens) shared += await shareNpcEntries(campaignId, characterId, keys, identity);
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
    const { stale } = await getInventory(`${inventoryUrl(campaignId)}?dmStale=1`, staleEntriesWire);
    if (stale.length === 0) break;
    const rows: { entryId: string; wrappedKey: string }[] = [];
    for (const item of stale) {
      const ctx = inventoryContextOf(campaignId, item);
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
    const result = await requestInventory(inventoryUrl(campaignId), { method: 'POST', body: JSON.stringify(body) }, looseObject({ rewrapped: int }));
    total += result.rewrapped;
    if (result.rewrapped === 0 || stale.length < 200) break;
  }
  return total;
}
