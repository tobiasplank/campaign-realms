/**
 * Inventory ledger of a campaign (phase P2c).
 *
 * GET  ?characters=<id>,..&parties=<id>,..  entries of these holders the
 *      caller may read (RLS: DM roles all, owners their characters, members
 *      their parties), the authors' signing keys, the owners' keys and the
 *      members of each party, read in pages (`loadLedger`); a part that
 *      fails fails the whole load. ?all=1 (DM roles): every entry of the campaign.
 * POST DM roles record changes that count at once, the loot of a fight only
 *      once (`loot`); owners exchange their
 *      coins; members deposit and ask for withdrawals; leaders hand out from
 *      the storage; DM roles and leaders decide withdrawals; members offer
 *      gifts and trades to other characters, which the receiving side
 *      accepts or declines (`trade`, `decideTrade`); members share
 *      party entries with newcomers; readers re-wrap entries for a new DM
 *      key (`rewrapDm`); DM roles flag entries whose DM wrap doesn't open
 *      (`flagDmWraps`). See InventoryWrite.
 * GET  ?checks=1 (DM roles): transfers waiting for a DM browser's check.
 *      POST `checkTransfer` confirms or declines one (audit WP-05c).
 * GET  ?missing=<party> or ?missing=all  entries of one party's storage, or
 *      of all the caller sees, which a member has no key for yet.
 * GET  ?dmStale=1  entries the caller reads that are still wrapped for an
 *      older DM key (after a rotation) or whose DM wrap a DM role flagged.
 *
 * Contents are end-to-end encrypted; the server checks sizes and roles only.
 */
import { createSupabaseServiceClient } from '../../../../lib/supabase';
import { loadOrigins, originKey, OriginsUnreadError } from '../../../../lib/closing/origins';
import type { APIRoute } from 'astro';
import { translate } from '../../../../i18n';
import { json, readJsonBody } from '../../../../lib/http';
import { characterRequest, errorResponse, UUID } from '../../../../lib/characters/server';
import {
  LOOT_DISTRIBUTED,
  MAX_FLAGGED_WRAPS,
  STORAGE_CHANGED,
  type TradeRefusal,
  type CharacterEntryWrite,
  type InventoryEntryWrite,
  type InventoryOwner,
  type InventoryResponse,
} from '../../../../lib/campaign/inventoryWire';
import { campaignRoleOf } from '../../../../lib/campaign/roles';
import { canBringCharacters } from '../../../../lib/rbac';
import { parseCharacterRules } from '../../../../lib/campaign/rules';
import { loadLedger } from '../../../../lib/campaign/inventoryServer';
import { allPages, idChunks } from '../../../../lib/api/paging';
import { isCharacterEntry, isWrapped, sealedOk } from '../../../../lib/campaign/inventoryEntryCheck';
import type { HybridPublicKeys, SigningPublicKeys } from '../../../../lib/crypto/types';
import type { Json } from '../../../../types/database.types';
import { errorCode } from '../../../../lib/api/errors';
import { limitErrorResponse } from '../../../../lib/storage/media';
import { hasOnly, isObject, objectWith } from '../../../../lib/validate';
import { parsePaperSteps, toPaperSteps } from '../../../../lib/documents/handover';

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

/** A storage's number as the browser read it (`storageChanges`) */
const isSeen = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < 1_000_000_000;

/** Numbers by storage, each of one the entries name */
const isSeenMap = (value: unknown, entries: readonly InventoryEntryWrite[]): value is Record<string, number> =>
  isObject(value) && Object.entries(value).every(([partyId, seen]) => isSeen(seen) && entries.some((entry) => 'partyId' in entry && entry.partyId === partyId));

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

  if (context.url.searchParams.get('npcTake') === '1') {
    if (!UUID.test(campaignId)) return errorResponse('notFound', 404, locale);
    const { data, error } = await supabase.rpc('npc_inventory_to_take', { p_campaign_id: campaignId });
    if (error) return rpcError(error, locale, 'Listing NPC entries to take over');
    return json({ success: true, missing: (data ?? []).map((row) => ({ entryId: row.entry_id, characterId: row.character_id, dmKeyVersion: row.dm_key_version })) });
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
  if (missing === 'all') {
    if (!UUID.test(campaignId)) return errorResponse('notFound', 404, locale);
    const rows = await allPages('inventory', (from, to) =>
      supabase.from('campaign_party_members').select('party_id').eq('campaign_id', campaignId).eq('status', 'active').order('party_id').order('character_id').range(from, to),
    );
    if (!rows) return errorResponse('serverError', 500, locale);
    // The function answers only for parties whose storage the caller reads
    const lists = await Promise.all([...new Set(rows.map((row) => row.party_id))].map(async (partyId) => ({ partyId, ...(await supabase.rpc('party_inventory_missing', { p_party_id: partyId })) })));
    const failure = lists.find((list) => list.error)?.error;
    if (failure) return rpcError(failure, locale, 'Listing missing keys');
    return json({ success: true, missing: lists.flatMap(({ partyId, data }) => (data ?? []).map((row) => ({ partyId, entryId: row.entry_id, userId: row.user_id }))) });
  }
  if (missing !== null) {
    if (!UUID.test(campaignId) || !UUID.test(missing)) return errorResponse('notFound', 404, locale);
    const { data, error } = await supabase.rpc('party_inventory_missing', { p_party_id: missing });
    if (error) return rpcError(error, locale, 'Listing missing keys');
    return json({ success: true, missing: (data ?? []).map((row) => ({ entryId: row.entry_id, userId: row.user_id })) });
  }
  // DM roles: how many requests for items are open (the number on the tab "Distribution")
  if (context.url.searchParams.get('asked') === '1') {
    if (!UUID.test(campaignId)) return errorResponse('notFound', 404, locale);
    const { count, error } = await supabase.from('campaign_inventory_entries').select('id', { count: 'exact', head: true }).eq('campaign_id', campaignId).eq('is_request', true).eq('status', 'pending');
    if (error) return rpcError(error, locale, 'Counting requests for items');
    return json({ success: true, open: count ?? 0 });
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

  const failed = (error: { code?: string | null }) => {
    console.error('[inventory] Loading failed:', errorCode(error));
    return errorResponse('serverError', 500, locale);
  };
  // RLS: members see the characters of their campaign
  const characterParts = await Promise.all(
    idChunks(characterIds).map((chunk) => supabase.from('characters').select(READER_COLUMNS).eq('campaign_id', campaignId).in('id', chunk)),
  );
  const characters: ReaderRow[] = [];
  for (const { data, error } of characterParts) {
    if (error) return failed(error);
    characters.push(...data);
  }

  // Owners of the active member characters of each party
  const memberParts = await Promise.all(
    idChunks(partyIds).map((chunk) =>
      allPages('inventory', (from, to) =>
        supabase
          .from('campaign_party_members')
          .select(`party_id, character:characters!inner(${READER_COLUMNS})`)
          .eq('campaign_id', campaignId)
          .eq('status', 'active')
          .in('party_id', chunk)
          .order('party_id')
          .order('character_id')
          .range(from, to),
      ),
    ),
  );
  const memberRows: { party_id: string; character: ReaderRow }[] = [];
  for (const part of memberParts) {
    if (!part) return errorResponse('serverError', 500, locale);
    memberRows.push(...part);
  }

  const found = characters.map((character) => character.id);
  if (!all && found.length + partyIds.length === 0) return errorResponse('notFound', 404, locale);
  // Before the entries: a change in between then refuses once too often, never once too rarely
  const storageChanges: Record<string, number> = {};
  const countParts = await Promise.all(idChunks(partyIds).map((chunk) => supabase.rpc('party_storage_counts', { p_campaign_id: campaignId, p_party_ids: chunk })));
  for (const { data, error } of countParts) {
    if (error) return failed(error);
    // Null while the caller lacks a key of the storage, whatever the generated type says
    for (const row of data) if (typeof row.changes === 'number') storageChanges[row.party_id] = row.changes;
  }
  const only = pending ? 'pending' : checks ? 'checks' : undefined;
  const entries = await loadLedger(supabase, campaignId, userId, all ? { all: true, only } : { characterIds: found, partyIds });
  if (!entries) return errorResponse('serverError', 500, locale);

  const former = entries.filter((entry) => entry.sealed.signature === '');
  try {
    const origins = await loadOrigins(createSupabaseServiceClient(), 'entry_id', former.map((entry) => entry.id));
    for (const entry of former) entry.origin = origins.get(originKey(entry.id, null, null));
  } catch (error) {
    // Without what was confirmed these entries would silently not count
    if (error instanceof OriginsUnreadError) return errorResponse('serverError', 500, locale);
    throw error;
  }

  const memberOwners = memberRows.map((row) => readerOf(row.character));
  const userIds = [...new Set([...characters.map(readerOf), ...memberOwners, ...entries.flatMap((entry) => (entry.sealed.signature ? [entry.authorId] : []))])];
  const profileParts = await Promise.all(
    idChunks(userIds).map((chunk) => supabase.from('profiles').select('id, public_key_ed25519, public_key_mldsa, public_key_x25519, public_key_mlkem').in('id', chunk)),
  );
  const authors: Record<string, SigningPublicKeys> = {};
  const hybrid = new Map<string, HybridPublicKeys | null>();
  for (const { data: profiles, error } of profileParts) {
    // Without its author's keys an entry can't be checked and would silently not count
    if (error) return failed(error);
    for (const profile of profiles) {
      if (profile.public_key_ed25519 && profile.public_key_mldsa) {
        authors[profile.id] = { ed25519PublicKey: profile.public_key_ed25519, mldsaPublicKey: profile.public_key_mldsa };
      }
      hybrid.set(
        profile.id,
        profile.public_key_x25519 && profile.public_key_mlkem ? { x25519PublicKey: profile.public_key_x25519, mlkemPublicKey: profile.public_key_mlkem } : null,
      );
    }
  }
  const ownerOf = (id: string): InventoryOwner => ({ id, publicKeys: hybrid.get(id) ?? null });
  // Owners of the requested characters and of every member character of the requested parties (the leader hands out to them)
  const owners: InventoryResponse['owners'] = Object.fromEntries(
    [...characters, ...memberRows.map((row) => row.character)].map((character) => [character.id, ownerOf(readerOf(character))]),
  );
  const members: InventoryResponse['members'] = Object.fromEntries(partyIds.map((partyId) => [partyId, [] as InventoryOwner[]]));
  for (const row of memberRows) {
    const list = members[row.party_id];
    const reader = readerOf(row.character);
    if (list && !list.some((owner) => owner.id === reader)) list.push(ownerOf(reader));
  }
  const { data: campaign, error: campaignError } = await supabase.from('campaigns').select('character_rules, owner_id, members:campaign_members(role)').eq('id', campaignId).eq('members.user_id', userId).maybeSingle();
  if (campaignError) return failed(campaignError);
  // Who became a guest keeps the character, but no longer writes text items or asks for items
  const plays = campaign !== null && canBringCharacters(campaignRoleOf(campaign.owner_id, userId, campaign.members[0]?.role));
  const rules = plays ? parseCharacterRules(campaign.character_rules) : null;
  const body: InventoryResponse = { entries, authors, owners, members, storageChanges, textItems: rules?.freeTextItems ?? 'dm', itemRequests: rules?.itemRequests ?? false };
  return json({ success: true, ...body });
};

/** Refusals whose reason the member should read */
const REFUSED: Record<string, [key: string, status: number]> = {
  passed_on: ['undoPassedOn', 403],
  item_requests_full: ['itemRequestsFull', 409],
  item_requests_off: ['itemRequestsOff', 403],
};

/** Checking a trade with papers (plan 07, phase 3) */
const TRADE_REFUSED: Record<TradeRefusal, 'changed' | 'sideGone'> & Record<string, string | undefined> = { trade_papers: 'changed', handover_conflict: 'changed', transfer_side_gone: 'sideGone' };

function rpcError(error: { code?: string; message: string; details?: string }, locale: Parameters<typeof errorResponse>[2], what: string): Response {
  const limit = limitErrorResponse(error, locale);
  if (limit) return limit;
  const refused = REFUSED[error.details ?? ''];
  if (refused) return errorResponse(...refused, locale);
  const trade = TRADE_REFUSED[error.details ?? ''];
  if (trade) return json({ success: false, error: translate(locale, `documents.trade.errors.${trade}`), code: error.details }, 409);
  if (error.details === STORAGE_CHANGED) return json({ success: false, error: translate(locale, 'characters.errors.storageChanged'), code: STORAGE_CHANGED }, 409);
  if (error.details === LOOT_DISTRIBUTED) return json({ success: false, error: translate(locale, 'characters.errors.revisionConflict'), code: LOOT_DISTRIBUTED }, 409);
  if (error.code === '42501') {
    // Read as a plain refusal, but it may also be a grant the database lacks
    console.error(`[inventory] ${what} refused by the database:`, errorCode(error));
    return errorResponse('forbidden', 403, locale);
  }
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

  // The loot of an ended fight counts once, whichever device is first
  if ('loot' in input) {
    const loot = objectWith(input.loot, ['encounterId', 'known', 'distributionId', 'entries']);
    if (
      Object.keys(input).length !== 1 ||
      !loot ||
      !isUuid(loot.encounterId) ||
      !(loot.known === null || isUuid(loot.known)) ||
      !isUuid(loot.distributionId) ||
      !Array.isArray(loot.entries) ||
      loot.entries.length > MAX_HOLDERS ||
      !loot.entries.every(isEntryWrite)
    ) {
      return errorResponse('invalidRequest', 400, locale);
    }
    const { error } = await supabase.rpc('distribute_encounter_loot', {
      p_campaign_id: campaignId,
      p_encounter_id: loot.encounterId,
      p_distribution_id: loot.distributionId,
      p_entries: loot.entries.map(toJson),
      ...(loot.known ? { p_known: loot.known } : {}),
    });
    if (error) return rpcError(error, locale, 'Handing out the loot of a fight');
    return json({ success: true });
  }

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

  if ('recover' in input) {
    if (Object.keys(input).length !== 1 || !isCharacterEntry(input.recover)) return errorResponse('invalidRequest', 400, locale);
    const { data, error } = await supabase.rpc('record_own_inventory_recovery', { p_campaign_id: campaignId, p_entry: toJson(input.recover) });
    if (error) return rpcError(error, locale, 'Picking up ammunition');
    return json({ success: true, ids: data ? [data] : [] });
  }

  if ('gift' in input) {
    if (Object.keys(input).length !== 1 || !isCharacterEntry(input.gift)) return errorResponse('invalidRequest', 400, locale);
    const { data, error } = await supabase.rpc('record_own_inventory_gift', { p_campaign_id: campaignId, p_entry: toJson(input.gift) });
    if (error) return rpcError(error, locale, 'Booking a gift');
    return json({ success: true, ids: data ? [data] : [] });
  }

  if ('text' in input) {
    if (Object.keys(input).length !== 1 || !isCharacterEntry(input.text)) return errorResponse('invalidRequest', 400, locale);
    const { data, error } = await supabase.rpc('record_own_inventory_text', { p_campaign_id: campaignId, p_entry: toJson(input.text) });
    if (error) return rpcError(error, locale, 'Writing text items');
    return json({ success: true, ids: data ? [data] : [] });
  }

  if ('askItem' in input) {
    if (Object.keys(input).length !== 1 || !isCharacterEntry(input.askItem)) return errorResponse('invalidRequest', 400, locale);
    const { error } = await supabase.rpc('request_item', { p_campaign_id: campaignId, p_entry: toJson(input.askItem) });
    if (error) return rpcError(error, locale, 'Asking for an item');
    return json({ success: true });
  }

  if ('decideItem' in input) {
    const decide = input.decideItem;
    if (Object.keys(input).length !== 1 || !isObject(decide) || !isUuid(decide.distributionId)) return errorResponse('invalidRequest', 400, locale);
    const answered = decide.decision === 'applied' || decide.decision === 'declined';
    if (answered ? !hasOnly(decide, ['distributionId', 'decision', 'answer']) || !isCharacterEntry(decide.answer) : decide.decision !== 'withdrawn' || !hasOnly(decide, ['distributionId', 'decision'])) {
      return errorResponse('invalidRequest', 400, locale);
    }
    const { error } = await supabase.rpc('decide_item_request', {
      p_campaign_id: campaignId,
      p_distribution_id: decide.distributionId,
      p_decision: decide.decision as string,
      ...(answered ? { p_answer: toJson(decide.answer as CharacterEntryWrite) } : {}),
    });
    if (error) return rpcError(error, locale, 'Deciding a request for an item');
    return json({ success: true });
  }

  if ('undo' in input) {
    if (Object.keys(input).length !== 1 || !isUuid(input.undo)) return errorResponse('invalidRequest', 400, locale);
    const { error } = await supabase.rpc('undo_own_inventory_entry', { p_campaign_id: campaignId, p_entry_id: input.undo });
    // Without a reason of its own: older than 15 minutes
    if (error?.code === '42501' && !error.details) return errorResponse('undoTooLate', 403, locale);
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
      !transfer.entries.every(isEntryWrite) ||
      !hasOnly(transfer, ['partyId', 'kind', 'entries', 'seen']) ||
      (transfer.seen !== undefined && (transfer.kind !== 'leader' || !isSeen(transfer.seen)))
    ) {
      return errorResponse('invalidRequest', 400, locale);
    }
    const { data, error } = await supabase.rpc('record_party_transfer', {
      p_campaign_id: campaignId,
      p_party_id: transfer.partyId,
      p_kind: transfer.kind as string,
      p_entries: (transfer.entries as InventoryEntryWrite[]).map(toJson),
      ...(isSeen(transfer.seen) ? { p_seen: transfer.seen } : {}),
    });
    if (error) return rpcError(error, locale, 'Recording a transfer');
    return json({ success: true, distributionId: data });
  }

  if ('decide' in input) {
    const decide = input.decide;
    if (Object.keys(input).length !== 1 || !isObject(decide) || !isUuid(decide.distributionId) || !['applied', 'declined', 'withdrawn'].includes(decide.decision as string) || !hasOnly(decide, ['distributionId', 'decision', 'seen']) || (decide.seen !== undefined && (decide.decision !== 'applied' || !isSeen(decide.seen)))) {
      return errorResponse('invalidRequest', 400, locale);
    }
    const { error } = await supabase.rpc('decide_party_request', { p_distribution_id: decide.distributionId, p_decision: decide.decision as string, ...(isSeen(decide.seen) ? { p_seen: decide.seen } : {}) });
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
    if (Object.keys(input).length !== 1 || !isObject(check) || !hasOnly(check, ['distributionId', 'confirmed', 'papers']) || !isUuid(check.distributionId) || typeof check.confirmed !== 'boolean') {
      return errorResponse('invalidRequest', 400, locale);
    }
    const papers = check.papers === undefined ? null : parsePaperSteps(check.papers);
    if (check.papers !== undefined && (!papers || !check.confirmed)) return errorResponse('invalidRequest', 400, locale);
    const { data, error } = await supabase.rpc('check_inventory_transfer', {
      p_distribution_id: check.distributionId,
      p_confirmed: check.confirmed,
      ...(papers ? { p_papers: toPaperSteps(papers) } : {}),
    });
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
    // Pages opened before 20270102120000 don't say whom they wrapped for
    const reader = isObject(share) ? share.userId : undefined;
    if (
      Object.keys(input).length !== 1 ||
      !isObject(share) ||
      !hasOnly(share, ['characterId', 'userId', 'rows']) ||
      !isUuid(share.characterId) ||
      (reader !== undefined && !isUuid(reader)) ||
      !Array.isArray(rows) ||
      rows.length === 0 ||
      rows.length > MAX_SHARE_ROWS ||
      !rows.every((row) => isObject(row) && Object.keys(row).length === 2 && isUuid(row.entryId) && isWrapped(row.wrappedKey))
    ) {
      return errorResponse('invalidRequest', 400, locale);
    }
    const { data, error } = await supabase.rpc('share_npc_inventory', {
      p_character_id: share.characterId,
      p_rows: rows.map((row) => ({ entryId: row.entryId as string, wrappedKey: row.wrappedKey as string, ...(isUuid(reader) && { userId: reader }) })),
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
    !input.entries.every(isEntryWrite) ||
    !hasOnly(input, ['distributionId', 'entries', 'seen']) ||
    (input.seen !== undefined && !isSeenMap(input.seen, input.entries))
  ) {
    return errorResponse('invalidRequest', 400, locale);
  }
  const { data, error } = await supabase.rpc('record_inventory_changes', {
    p_campaign_id: campaignId,
    p_entries: (input.entries as InventoryEntryWrite[]).map(toJson),
    ...(distributionId ? { p_distribution_id: distributionId } : {}),
    ...(isObject(input.seen) ? { p_seen: input.seen as Record<string, number> } : {}),
  });
  if (error) return rpcError(error, locale, 'Recording');
  return json({ success: true, ids: data ?? [] });
};
