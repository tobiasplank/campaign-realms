/**
 * Inventory ledger of a campaign (phase P2c).
 *
 * GET  ?characters=<id>,..&parties=<id>,..  entries of these holders the
 *      caller may read (RLS: DM roles all, owners their characters, members
 *      their parties), the authors' signing keys, the owners' keys and the
 *      members of each party. ?all=1 (DM roles): every entry of the campaign.
 * POST DM roles record changes that count at once; owners exchange their
 *      coins; members deposit and ask for withdrawals; leaders hand out from
 *      the storage; DM roles and leaders decide withdrawals; members offer
 *      gifts and trades to other characters, which the receiving side
 *      accepts or declines (`trade`, `decideTrade`); members share
 *      party entries with newcomers; readers re-wrap entries for a new DM
 *      key (`rewrapDm`); DM roles flag entries whose DM wrap doesn't open
 *      (`flagDmWraps`). See InventoryWrite.
 * GET  ?checks=1 (DM roles): transfers waiting for a DM browser's check.
 *      POST `checkTransfer` confirms or declines one (audit WP-05c).
 * GET  ?dmStale=1  entries the caller reads that are still wrapped for an
 *      older DM key (after a rotation) or whose DM wrap a DM role flagged.
 *
 * Contents are end-to-end encrypted; the server checks sizes and roles only.
 */
import type { APIRoute } from 'astro';
import { json, readJsonBody } from '../../../../lib/http';
import { characterRequest, errorResponse, UUID } from '../../../../lib/characters/server';
import { byteaToBase64 } from '../../../../lib/characters/wire';
import {
  MAX_FLAGGED_WRAPS,
  toAuthorRole,
  toCheckState,
  toInventoryStatus,
  type CharacterEntryWrite,
  type InventoryEntryWrite,
  type InventoryOwner,
  type InventoryResponse,
  type StoredInventoryEntry,
} from '../../../../lib/campaign/inventoryWire';
import { isCharacterEntry, isWrapped, sealedOk } from '../../../../lib/campaign/inventoryEntryCheck';
import type { HybridPublicKeys, SigningPublicKeys } from '../../../../lib/crypto/types';
import type { Json } from '../../../../types/database.types';
import { errorCode } from '../../../../lib/api/errors';
import { limitErrorResponse } from '../../../../lib/storage/media';
import { isObject } from '../../../../lib/validate';

const MAX_HOLDERS = 200;
const MAX_RECIPIENTS = 100;
const MAX_SHARE_ROWS = 500;
/** Matches the limit of rewrap_inventory_for_dm and inventory_dm_stale */
const MAX_REWRAP_ROWS = 200;
const MAX_BODY_BYTES = 4_000_000;

const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);

function isEntryWrite(value: unknown): value is InventoryEntryWrite {
  if (isCharacterEntry(value)) return true;
  if (!isObject(value) || Object.keys(value).length !== 7 || !isUuid(value.partyId) || !sealedOk(value)) return false;
  const recipients = value.recipients;
  return (
    Array.isArray(recipients) &&
    recipients.length <= MAX_RECIPIENTS &&
    recipients.every((recipient) => isObject(recipient) && Object.keys(recipient).length === 2 && isUuid(recipient.userId) && isWrapped(recipient.wrappedKey))
  );
}

const toJson = (entry: InventoryEntryWrite): Json => {
  const sealed = { dmKeyVersion: entry.dmKeyVersion, dmWrappedKey: entry.dmWrappedKey, iv: entry.iv, ciphertext: entry.ciphertext, signature: entry.signature };
  return 'characterId' in entry
    ? { ...sealed, characterId: entry.characterId, ownerWrappedKey: entry.ownerWrappedKey }
    : { ...sealed, partyId: entry.partyId, recipients: entry.recipients.map((recipient) => ({ userId: recipient.userId, wrappedKey: recipient.wrappedKey })) };
};

const ids = (value: string | null) => [...new Set((value ?? '').split(',').filter(Boolean))];

// Who reads a character's entries: the owner, for an NPC its controller while it has one
const READER_COLUMNS = 'id, owner_id, kind, npc:campaign_npcs(controller_id)';
interface ReaderRow {
  id: string;
  owner_id: string;
  kind: string;
  npc: { controller_id: string | null } | { controller_id: string | null }[] | null;
}
function readerOf(row: ReaderRow): string {
  const npc = Array.isArray(row.npc) ? row.npc[0] : row.npc;
  return row.kind === 'npc' && npc?.controller_id ? npc.controller_id : row.owner_id;
}

export const GET: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, userId } = request;
  const campaignId = context.params.id ?? '';
  const npcMissing = context.url.searchParams.get('npcMissing');
  if (npcMissing !== null) {
    if (!UUID.test(campaignId) || !UUID.test(npcMissing)) return errorResponse('notFound', 404, locale);
    const { data, error } = await supabase.rpc('npc_inventory_missing', { p_character_id: npcMissing });
    if (error) return rpcError(error, locale, 'Listing missing NPC keys');
    return json({ success: true, missing: (data ?? []).map((row) => ({ entryId: row.entry_id, userId: row.user_id })) });
  }

  if (context.url.searchParams.get('dmStale') === '1') {
    if (!UUID.test(campaignId)) return errorResponse('notFound', 404, locale);
    const { data, error } = await supabase.rpc('inventory_dm_stale', { p_campaign_id: campaignId });
    if (error) return rpcError(error, locale, 'Listing entries for the new DM key');
    return json({
      success: true,
      stale: (data ?? []).map((row) => ({ entryId: row.entry_id, characterId: row.character_id, partyId: row.party_id, wrappedKey: row.wrapped_key, readerKeyVersion: row.reader_key_version })),
    });
  }

  const missing = context.url.searchParams.get('missing');
  if (missing !== null) {
    if (!UUID.test(campaignId) || !UUID.test(missing)) return errorResponse('notFound', 404, locale);
    const { data, error } = await supabase.rpc('party_inventory_missing', { p_party_id: missing });
    if (error) return rpcError(error, locale, 'Listing missing keys');
    return json({ success: true, missing: (data ?? []).map((row) => ({ entryId: row.entry_id, userId: row.user_id })) });
  }
  // DM roles: open requests of the campaign (the automatic shop booking, phase H)
  const pending = context.url.searchParams.get('pending') === '1';
  // DM roles: transfers waiting for a check (audit WP-05c)
  const checks = context.url.searchParams.get('checks') === '1';
  const all = pending || checks || context.url.searchParams.get('all') === '1';
  const characterIds = ids(context.url.searchParams.get('characters'));
  const partyIds = ids(context.url.searchParams.get('parties'));
  if (
    !UUID.test(campaignId) ||
    (!all && characterIds.length + partyIds.length === 0) ||
    characterIds.length + partyIds.length > MAX_HOLDERS ||
    ![...characterIds, ...partyIds].every((id) => UUID.test(id))
  ) {
    return errorResponse('notFound', 404, locale);
  }

  // RLS: members see the characters of their campaign
  const { data: characters } = characterIds.length
    ? await supabase.from('characters').select(READER_COLUMNS).eq('campaign_id', campaignId).in('id', characterIds)
    : { data: [] as ReaderRow[] };
  const found = (characters ?? []).map((character) => character.id);

  // Owners of the active member characters of each party
  const { data: memberRows } = partyIds.length
    ? await supabase
        .from('campaign_party_members')
        .select(`party_id, character:characters!inner(${READER_COLUMNS})`)
        .eq('campaign_id', campaignId)
        .eq('status', 'active')
        .in('party_id', partyIds)
    : { data: [] as { party_id: string; character: ReaderRow }[] };

  // RLS: DM roles read every row, owners the rows of their characters, members those of their parties
  let query = supabase
    .from('campaign_inventory_parties')
    .select(
      'character_id, party_id, recipient_id, wrapped_key, entry:campaign_inventory_entries!inner(id, author_id, author_role, status, distribution_id, dm_key_version, reader_key_version, dm_wrapped_key, iv, ciphertext, signature, created_at, decided_by, shop_id, check_state)',
    )
    .eq('campaign_id', campaignId);
  if (pending) query = query.eq('entry.status', 'pending');
  if (checks) query = query.eq('entry.check_state', 'waiting');
  if (!all) {
    const filters = [found.length ? `character_id.in.(${found.join(',')})` : null, partyIds.length ? `party_id.in.(${partyIds.join(',')})` : null].filter(Boolean);
    if (filters.length === 0) return errorResponse('notFound', 404, locale);
    query = query.or(filters.join(','));
  }
  const { data: rows, error } = await query;
  if (error) {
    console.error('[inventory] Loading failed:', errorCode(error));
    return errorResponse('serverError', 500, locale);
  }

  // One entry per id: a party entry has a row per member; keep the caller's
  const byId = new Map<string, StoredInventoryEntry>();
  for (const row of rows ?? []) {
    const entry = row.entry;
    const status = toInventoryStatus(entry.status);
    const dmWrappedKey = byteaToBase64(entry.dm_wrapped_key);
    const iv = byteaToBase64(entry.iv);
    const ciphertext = byteaToBase64(entry.ciphertext);
    const signature = byteaToBase64(entry.signature);
    if (!status || !dmWrappedKey || !iv || !ciphertext || !signature) continue;
    const mine = row.party_id === null || row.recipient_id === userId;
    const existing = byId.get(entry.id);
    if (existing && (existing.readerWrappedKey || !mine)) continue;
    byId.set(entry.id, {
      id: entry.id,
      characterId: row.character_id,
      partyId: row.party_id,
      authorId: entry.author_id,
      authorRole: toAuthorRole(entry.author_role),
      status,
      distributionId: entry.distribution_id,
      dmKeyVersion: entry.dm_key_version,
      readerKeyVersion: entry.reader_key_version,
      dmWrappedKey,
      readerWrappedKey: mine ? byteaToBase64(row.wrapped_key) : null,
      sealed: { iv, ciphertext, signature },
      createdAt: entry.created_at,
      decidedBy: entry.decided_by,
      shopId: entry.shop_id,
      checkState: toCheckState(entry.check_state),
    });
  }
  const entries = [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));

  const memberOwners = (memberRows ?? []).map((row) => readerOf(row.character));
  const userIds = [...new Set([...(characters ?? []).map(readerOf), ...memberOwners, ...entries.map((entry) => entry.authorId)])];
  const { data: profiles } = userIds.length
    ? await supabase.from('profiles').select('id, public_key_ed25519, public_key_mldsa, public_key_x25519, public_key_mlkem').in('id', userIds)
    : { data: [] };
  const authors: Record<string, SigningPublicKeys> = {};
  const hybrid = new Map<string, HybridPublicKeys | null>();
  for (const profile of profiles ?? []) {
    if (profile.public_key_ed25519 && profile.public_key_mldsa) {
      authors[profile.id] = { ed25519PublicKey: profile.public_key_ed25519, mldsaPublicKey: profile.public_key_mldsa };
    }
    hybrid.set(
      profile.id,
      profile.public_key_x25519 && profile.public_key_mlkem ? { x25519PublicKey: profile.public_key_x25519, mlkemPublicKey: profile.public_key_mlkem } : null,
    );
  }
  const ownerOf = (id: string): InventoryOwner => ({ id, publicKeys: hybrid.get(id) ?? null });
  // Owners of the requested characters and of every member character of the requested parties (the leader hands out to them)
  const owners: InventoryResponse['owners'] = Object.fromEntries(
    [...(characters ?? []), ...(memberRows ?? []).map((row) => row.character)].map((character) => [character.id, ownerOf(readerOf(character))]),
  );
  const members: InventoryResponse['members'] = Object.fromEntries(partyIds.map((partyId) => [partyId, [] as InventoryOwner[]]));
  for (const row of memberRows ?? []) {
    const list = members[row.party_id];
    const reader = readerOf(row.character);
    if (list && !list.some((owner) => owner.id === reader)) list.push(ownerOf(reader));
  }
  const body: InventoryResponse = { entries, authors, owners, members };
  return json({ success: true, ...body });
};

function rpcError(error: { code?: string; message: string; details?: string }, locale: Parameters<typeof errorResponse>[2], what: string): Response {
  const limit = limitErrorResponse(error, locale);
  if (limit) return limit;
  if (error.code === '42501') return errorResponse('forbidden', 403, locale);
  if (error.code === '40001' || error.code === '23505') return errorResponse('revisionConflict', 409, locale);
  if (error.code === '23503') return errorResponse('notFound', 404, locale);
  if (error.code === '23514' || error.code === '22023') return errorResponse('invalidRequest', 400, locale);
  if (error.code === 'P0002') return errorResponse('notFound', 404, locale);
  console.error(`[inventory] ${what} failed:`, errorCode(error));
  return errorResponse('serverError', 500, locale);
}

export const POST: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale } = request;
  const campaignId = context.params.id ?? '';
  if (!UUID.test(campaignId)) return errorResponse('notFound', 404, locale);
  const body = await readJsonBody(context.request, MAX_BODY_BYTES);
  if (!body.ok) return errorResponse('invalidRequest', body.status, locale);
  const input = body.value;
  if (!isObject(input) || Object.keys(input).length === 0) return errorResponse('invalidRequest', 400, locale);

  if ('exchange' in input) {
    if (Object.keys(input).length !== 1 || !isCharacterEntry(input.exchange)) return errorResponse('invalidRequest', 400, locale);
    const { data, error } = await supabase.rpc('record_own_inventory_exchange', { p_campaign_id: campaignId, p_entry: toJson(input.exchange) });
    if (error) return rpcError(error, locale, 'Recording an exchange');
    return json({ success: true, ids: data ? [data] : [] });
  }

  if ('use' in input) {
    if (Object.keys(input).length !== 1 || !isCharacterEntry(input.use)) return errorResponse('invalidRequest', 400, locale);
    const { data, error } = await supabase.rpc('record_own_inventory_use', { p_campaign_id: campaignId, p_entry: toJson(input.use) });
    if (error) return rpcError(error, locale, 'Using items');
    return json({ success: true, ids: data ? [data] : [] });
  }

  if ('gift' in input) {
    if (Object.keys(input).length !== 1 || !isCharacterEntry(input.gift)) return errorResponse('invalidRequest', 400, locale);
    const { data, error } = await supabase.rpc('record_own_inventory_gift', { p_campaign_id: campaignId, p_entry: toJson(input.gift) });
    if (error) return rpcError(error, locale, 'Booking a gift');
    return json({ success: true, ids: data ? [data] : [] });
  }

  if ('undo' in input) {
    if (Object.keys(input).length !== 1 || !isUuid(input.undo)) return errorResponse('invalidRequest', 400, locale);
    const { error } = await supabase.rpc('undo_own_inventory_entry', { p_campaign_id: campaignId, p_entry_id: input.undo });
    if (error) return rpcError(error, locale, 'Undoing an entry');
    return json({ success: true });
  }

  if ('condition' in input) {
    const condition = input.condition;
    if (Object.keys(input).length !== 1 || !isObject(condition) || Object.keys(condition).length !== 2 || !['wear', 'repair', 'request'].includes(condition.mode as string) || !isCharacterEntry(condition.entry)) {
      return errorResponse('invalidRequest', 400, locale);
    }
    const { data, error } = await supabase.rpc('record_own_condition_change', { p_campaign_id: campaignId, p_entry: toJson(condition.entry), p_mode: condition.mode as string });
    if (error) return rpcError(error, locale, 'Recording a condition change');
    return json({ success: true, distributionId: data ?? null });
  }

  if ('shopRequest' in input) {
    const shop = input.shopRequest;
    if (Object.keys(input).length !== 1 || !isObject(shop) || Object.keys(shop).length !== 2 || !isUuid(shop.shopId) || !isCharacterEntry(shop.entry)) {
      return errorResponse('invalidRequest', 400, locale);
    }
    const { data, error } = await supabase.rpc('request_shop_trade', { p_campaign_id: campaignId, p_shop_id: shop.shopId, p_entry: toJson(shop.entry) });
    if (error) return rpcError(error, locale, 'Requesting a shop trade');
    return json({ success: true, distributionId: data ?? null });
  }

  if ('decideShop' in input) {
    const decide = input.decideShop;
    if (Object.keys(input).length !== 1 || !isObject(decide) || !isUuid(decide.distributionId) || !['applied', 'declined', 'withdrawn'].includes(decide.decision as string)) {
      return errorResponse('invalidRequest', 400, locale);
    }
    const { error } = await supabase.rpc('decide_shop_trade', { p_distribution_id: decide.distributionId, p_decision: decide.decision as string });
    if (error) return rpcError(error, locale, 'Deciding a shop request');
    return json({ success: true });
  }

  if ('decideCondition' in input) {
    const decide = input.decideCondition;
    if (Object.keys(input).length !== 1 || !isObject(decide) || !isUuid(decide.distributionId) || !['applied', 'declined', 'withdrawn'].includes(decide.decision as string)) {
      return errorResponse('invalidRequest', 400, locale);
    }
    const { error } = await supabase.rpc('decide_condition_request', { p_distribution_id: decide.distributionId, p_decision: decide.decision as string });
    if (error) return rpcError(error, locale, 'Deciding a repair request');
    return json({ success: true });
  }

  if ('transfer' in input) {
    const transfer = input.transfer;
    if (
      Object.keys(input).length !== 1 ||
      !isObject(transfer) ||
      !isUuid(transfer.partyId) ||
      !['deposit', 'withdrawal', 'leader'].includes(transfer.kind as string) ||
      !Array.isArray(transfer.entries) ||
      transfer.entries.length < 2 ||
      transfer.entries.length > MAX_RECIPIENTS + 1 ||
      !transfer.entries.every(isEntryWrite)
    ) {
      return errorResponse('invalidRequest', 400, locale);
    }
    const { data, error } = await supabase.rpc('record_party_transfer', {
      p_campaign_id: campaignId,
      p_party_id: transfer.partyId,
      p_kind: transfer.kind as string,
      p_entries: (transfer.entries as InventoryEntryWrite[]).map(toJson),
    });
    if (error) return rpcError(error, locale, 'Recording a transfer');
    return json({ success: true, distributionId: data });
  }

  if ('decide' in input) {
    const decide = input.decide;
    if (Object.keys(input).length !== 1 || !isObject(decide) || !isUuid(decide.distributionId) || !['applied', 'declined', 'withdrawn'].includes(decide.decision as string)) {
      return errorResponse('invalidRequest', 400, locale);
    }
    const { error } = await supabase.rpc('decide_party_request', { p_distribution_id: decide.distributionId, p_decision: decide.decision as string });
    if (error) return rpcError(error, locale, 'Deciding a request');
    return json({ success: true });
  }

  if ('trade' in input) {
    const trade = input.trade;
    if (
      Object.keys(input).length !== 1 ||
      !isObject(trade) ||
      Object.keys(trade).length !== 3 ||
      !isUuid(trade.fromId) ||
      !isUuid(trade.toId) ||
      trade.fromId === trade.toId ||
      !Array.isArray(trade.entries) ||
      trade.entries.length !== 2 ||
      !trade.entries.every(isCharacterEntry)
    ) {
      return errorResponse('invalidRequest', 400, locale);
    }
    const { data, error } = await supabase.rpc('record_character_trade', {
      p_campaign_id: campaignId,
      p_from: trade.fromId,
      p_to: trade.toId,
      p_entries: (trade.entries as CharacterEntryWrite[]).map(toJson),
    });
    if (error) return rpcError(error, locale, 'Recording a trade');
    return json({ success: true, distributionId: data });
  }

  if ('checkTransfer' in input) {
    const check = input.checkTransfer;
    if (Object.keys(input).length !== 1 || !isObject(check) || Object.keys(check).length !== 2 || !isUuid(check.distributionId) || typeof check.confirmed !== 'boolean') {
      return errorResponse('invalidRequest', 400, locale);
    }
    const { data, error } = await supabase.rpc('check_inventory_transfer', { p_distribution_id: check.distributionId, p_confirmed: check.confirmed });
    if (error) return rpcError(error, locale, 'Checking a transfer');
    return json({ success: true, decided: data === true });
  }

  if ('decideTrade' in input) {
    const decide = input.decideTrade;
    if (Object.keys(input).length !== 1 || !isObject(decide) || !isUuid(decide.distributionId) || !['applied', 'declined', 'withdrawn'].includes(decide.decision as string)) {
      return errorResponse('invalidRequest', 400, locale);
    }
    const { error } = await supabase.rpc('decide_character_trade', { p_distribution_id: decide.distributionId, p_decision: decide.decision as string });
    if (error) return rpcError(error, locale, 'Deciding a trade');
    return json({ success: true });
  }

  if ('shareNpc' in input) {
    const share = input.shareNpc;
    const rows = isObject(share) ? share.rows : null;
    if (
      Object.keys(input).length !== 1 ||
      !isObject(share) ||
      !isUuid(share.characterId) ||
      !Array.isArray(rows) ||
      rows.length === 0 ||
      rows.length > MAX_SHARE_ROWS ||
      !rows.every((row) => isObject(row) && Object.keys(row).length === 2 && isUuid(row.entryId) && isWrapped(row.wrappedKey))
    ) {
      return errorResponse('invalidRequest', 400, locale);
    }
    const { data, error } = await supabase.rpc('share_npc_inventory', {
      p_character_id: share.characterId,
      p_rows: rows.map((row) => ({ entryId: row.entryId as string, wrappedKey: row.wrappedKey as string })),
    });
    if (error) return rpcError(error, locale, 'Sharing NPC entries');
    return json({ success: true, shared: data ?? 0 });
  }

  // DM roles report entries whose DM wrap doesn't open (F-A5-3); the RPC checks the role
  if ('flagDmWraps' in input) {
    const flag = input.flagDmWraps;
    const ids = isObject(flag) ? flag.entryIds : null;
    if (
      Object.keys(input).length !== 1 ||
      !isObject(flag) ||
      Object.keys(flag).length !== 1 ||
      !Array.isArray(ids) ||
      ids.length === 0 ||
      ids.length > MAX_FLAGGED_WRAPS ||
      !ids.every(isUuid)
    ) {
      return errorResponse('invalidRequest', 400, locale);
    }
    const { data, error } = await supabase.rpc('flag_inventory_dm_wraps', { p_campaign_id: campaignId, p_entry_ids: ids });
    if (error) return rpcError(error, locale, 'Flagging broken DM wraps');
    return json({ success: true, flagged: data ?? 0 });
  }

  if ('rewrapDm' in input) {
    const rewrap = input.rewrapDm;
    const rows = isObject(rewrap) ? rewrap.rows : null;
    if (
      Object.keys(input).length !== 1 ||
      !isObject(rewrap) ||
      !Number.isInteger(rewrap.dmKeyVersion) ||
      (rewrap.dmKeyVersion as number) < 1 ||
      !Array.isArray(rows) ||
      rows.length === 0 ||
      rows.length > MAX_REWRAP_ROWS ||
      !rows.every((row) => isObject(row) && Object.keys(row).length === 2 && isUuid(row.entryId) && isWrapped(row.wrappedKey))
    ) {
      return errorResponse('invalidRequest', 400, locale);
    }
    const { data, error } = await supabase.rpc('rewrap_inventory_for_dm', {
      p_campaign_id: campaignId,
      p_dm_key_version: rewrap.dmKeyVersion as number,
      p_rows: rows.map((row) => ({ entryId: row.entryId as string, wrappedKey: row.wrappedKey as string })),
    });
    if (error) return rpcError(error, locale, 'Re-wrapping entries for the DM key');
    return json({ success: true, rewrapped: data ?? 0 });
  }

  if ('share' in input) {
    const share = input.share;
    const rows = isObject(share) ? share.rows : null;
    if (
      Object.keys(input).length !== 1 ||
      !isObject(share) ||
      !isUuid(share.partyId) ||
      !Array.isArray(rows) ||
      rows.length === 0 ||
      rows.length > MAX_SHARE_ROWS ||
      !rows.every((row) => isObject(row) && Object.keys(row).length === 3 && isUuid(row.entryId) && isUuid(row.userId) && isWrapped(row.wrappedKey))
    ) {
      return errorResponse('invalidRequest', 400, locale);
    }
    const { data, error } = await supabase.rpc('share_party_inventory', {
      p_campaign_id: campaignId,
      p_party_id: share.partyId,
      p_rows: rows.map((row) => ({ entryId: row.entryId as string, userId: row.userId as string, wrappedKey: row.wrappedKey as string })),
    });
    if (error) return rpcError(error, locale, 'Sharing party entries');
    return json({ success: true, shared: data ?? 0 });
  }

  const distributionId = input.distributionId;
  if (
    !(distributionId === null || isUuid(distributionId)) ||
    !Array.isArray(input.entries) ||
    input.entries.length === 0 ||
    input.entries.length > MAX_HOLDERS ||
    !input.entries.every(isEntryWrite)
  ) {
    return errorResponse('invalidRequest', 400, locale);
  }
  const { data, error } = await supabase.rpc('record_inventory_changes', {
    p_campaign_id: campaignId,
    p_entries: (input.entries as InventoryEntryWrite[]).map(toJson),
    ...(distributionId ? { p_distribution_id: distributionId } : {}),
  });
  if (error) return rpcError(error, locale, 'Recording');
  return json({ success: true, ids: data ?? [] });
};
