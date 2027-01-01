/**
 * Server side of reading the inventory ledger (phase P2c; reading in pages:
 * package S1 of documentation/20261223_audit_2a_fixplan.md). A party entry
 * has one row per member, so a few hundred entries are enough to pass
 * `max_rows`; a cut list would give wrong holdings without any error.
 */
import { byteaToBase64 } from '../characters/wire';
import { allPages, idChunks } from '../api/paging';
import type { createSupabaseServerClient } from '../supabase';
import { FORMER_DECIDER, toAuthorRole, toCheckState, toInventoryStatus, type StoredInventoryEntry } from './inventoryWire';

type ServerClient = ReturnType<typeof createSupabaseServerClient>;

export type LedgerScope =
  /** Every entry the caller reads, or only open requests or transfers waiting for a check */
  | { all: true; only?: 'pending' | 'checks' }
  | { characterIds: readonly string[]; partyIds: readonly string[] };

const ROW_COLUMNS =
  'character_id, party_id, recipient_id, wrapped_key, entry:campaign_inventory_entries!inner(id, author_id, former_author, author_role, status, distribution_id, dm_key_version, reader_key_version, dm_wrapped_key, iv, ciphertext, signature, created_at, decided_by, former_decider, shop_id, check_state)';
const LEFT_COLUMNS =
  'id, party_id, author_id, former_author, author_role, status, distribution_id, dm_key_version, reader_key_version, dm_wrapped_key, iv, ciphertext, signature, created_at, decided_by, former_decider, shop_id, check_state, readers:campaign_inventory_parties(entry_id)';

/** One query per part: everything at once, or the holders in groups that fit into an address */
function partsOf(scope: LedgerScope): { column: 'character_id' | 'party_id'; ids: string[] }[] | null {
  if ('all' in scope) return null;
  return [
    ...idChunks(scope.characterIds).map((ids) => ({ column: 'character_id' as const, ids })),
    ...idChunks(scope.partyIds).map((ids) => ({ column: 'party_id' as const, ids })),
  ];
}

function loadRows(supabase: ServerClient, campaignId: string, scope: LedgerScope, part: { column: 'character_id' | 'party_id'; ids: string[] } | null) {
  // RLS: DM roles read every row, owners the rows of their characters, members those of their parties
  return allPages('inventory', (from, to) => {
    let query = supabase.from('campaign_inventory_parties').select(ROW_COLUMNS).eq('campaign_id', campaignId);
    if ('all' in scope && scope.only === 'pending') query = query.eq('entry.status', 'pending');
    if ('all' in scope && scope.only === 'checks') query = query.eq('entry.check_state', 'waiting');
    if (part) query = query.in(part.column, part.ids);
    // Ids grow with time, so entries written while the pages load come last
    return query.order('id').range(from, to);
  });
}

/**
 * Entries of party storages nobody but the DM roles has a key of any more:
 * the rows of its readers go with their accounts, the entry stays and counts.
 * RLS: only DM roles see them, and share them with the party's members again.
 */
function loadLeft(supabase: ServerClient, campaignId: string, scope: LedgerScope, partyIds: string[] | null) {
  return allPages('inventory', (from, to) => {
    let query = supabase.from('campaign_inventory_entries').select(LEFT_COLUMNS).eq('campaign_id', campaignId).is('readers', null);
    if ('all' in scope && scope.only === 'pending') query = query.eq('status', 'pending');
    if ('all' in scope && scope.only === 'checks') query = query.eq('check_state', 'waiting');
    query = partyIds ? query.in('party_id', partyIds) : query.not('party_id', 'is', null);
    return query.order('id').range(from, to);
  });
}

/**
 * The complete ledger of a scope, oldest entry first, one entry per id: a
 * party entry has a row per member, and the caller's own row wins. Null when
 * any page fails.
 */
export async function loadLedger(supabase: ServerClient, campaignId: string, userId: string, scope: LedgerScope): Promise<StoredInventoryEntry[] | null> {
  // First: an entry shared in between then stands in both lists, never in none
  const left = await Promise.all(('all' in scope ? [null] : idChunks(scope.partyIds)).map((ids) => loadLeft(supabase, campaignId, scope, ids)));
  const loaded = await Promise.all((partsOf(scope) ?? [null]).map((part) => loadRows(supabase, campaignId, scope, part)));
  const byId = new Map<string, StoredInventoryEntry>();
  const alone = left.map((entries) => entries?.map((entry) => ({ character_id: null, party_id: entry.party_id, recipient_id: null, wrapped_key: null, entry })) ?? null);
  for (const rows of [...alone, ...loaded]) {
    if (!rows) return null;
    for (const row of rows) {
      const entry = row.entry;
      const mine = row.party_id === null || row.recipient_id === userId;
      const existing = byId.get(entry.id);
      if (existing && (existing.readerWrappedKey || !mine)) continue;
      const status = toInventoryStatus(entry.status);
      const dmWrappedKey = byteaToBase64(entry.dm_wrapped_key);
      const iv = byteaToBase64(entry.iv);
      const ciphertext = byteaToBase64(entry.ciphertext);
      const signature = byteaToBase64(entry.signature);
      if (!status || !dmWrappedKey || !iv || !ciphertext || signature === null) continue;
      byId.set(entry.id, {
        id: entry.id,
        characterId: row.character_id,
        partyId: row.party_id,
        // After a deletion a random stand-in still tells what one person wrote together
        authorId: entry.author_id ?? entry.former_author ?? '',
        authorRole: toAuthorRole(entry.author_role),
        status,
        distributionId: entry.distribution_id,
        dmKeyVersion: entry.dm_key_version,
        readerKeyVersion: entry.reader_key_version,
        dmWrappedKey,
        readerWrappedKey: mine ? byteaToBase64(row.wrapped_key) : null,
        sealed: { iv, ciphertext, signature },
        createdAt: entry.created_at,
        decidedBy: entry.decided_by ?? (entry.former_decider ? FORMER_DECIDER : null),
        shopId: entry.shop_id,
        checkState: toCheckState(entry.check_state),
      });
    }
  }
  return [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}
