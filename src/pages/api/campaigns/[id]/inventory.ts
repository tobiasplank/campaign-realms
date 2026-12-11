/**
 * Inventory ledger of a campaign (phase P2c).
 *
 * GET  ?characters=<id>,<id>  entries of these characters the caller may read
 *                             (RLS: DM roles all, owners their own), the
 *                             authors' signing keys and the owners' keys
 * POST DM roles record changes; they count at once. With `exchange` the
 *      owner records an exchange of their own character's coins.
 *
 * Contents are end-to-end encrypted; the server checks sizes only.
 */
import type { APIRoute } from 'astro';
import { json } from '../../../../lib/http';
import { characterRequest, errorResponse, UUID } from '../../../../lib/characters/server';
import { base64ByteLength, byteaToBase64, readJsonBody } from '../../../../lib/characters/wire';
import { CIPHERTEXT_TIERS } from '../../../../lib/crypto/padding';
import { HYBRID_WRAPPED_BYTES } from '../../../../lib/crypto/keyWrap';
import { HYBRID_SIGNATURE_BYTES } from '../../../../lib/crypto/signing';
import { toInventoryStatus, type InventoryEntryWrite, type InventoryResponse, type StoredInventoryEntry } from '../../../../lib/campaign/inventoryWire';
import type { SigningPublicKeys } from '../../../../lib/crypto/types';
import type { Json } from '../../../../types/database.types';

const MAX_CHARACTERS = 200;
const MAX_BODY_BYTES = 2_000_000;
/** Tiers up to 64 KiB, the column limit */
const TIERS = CIPHERTEXT_TIERS.filter((tier) => tier <= 64 * 1024) as readonly number[];

const isWrapped = (value: unknown) => base64ByteLength(value, HYBRID_WRAPPED_BYTES) === HYBRID_WRAPPED_BYTES;

function isEntryWrite(value: unknown): value is InventoryEntryWrite {
  if (typeof value !== 'object' || value === null) return false;
  const entry = value as Record<string, unknown>;
  return (
    Object.keys(entry).length === 7 &&
    typeof entry.characterId === 'string' &&
    UUID.test(entry.characterId) &&
    Number.isInteger(entry.dmKeyVersion) &&
    (entry.dmKeyVersion as number) > 0 &&
    isWrapped(entry.dmWrappedKey) &&
    isWrapped(entry.ownerWrappedKey) &&
    base64ByteLength(entry.iv, 12) === 12 &&
    TIERS.includes(base64ByteLength(entry.ciphertext, 64 * 1024) ?? -1) &&
    base64ByteLength(entry.signature, HYBRID_SIGNATURE_BYTES) === HYBRID_SIGNATURE_BYTES
  );
}

export const GET: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale } = request;
  const campaignId = context.params.id ?? '';
  const characterIds = [...new Set((context.url.searchParams.get('characters') ?? '').split(',').filter(Boolean))];
  if (!UUID.test(campaignId) || characterIds.length === 0 || characterIds.length > MAX_CHARACTERS || !characterIds.every((id) => UUID.test(id))) {
    return errorResponse('notFound', 404, locale);
  }

  // RLS: members see the characters of their campaign
  const { data: characters } = await supabase.from('characters').select('id, owner_id').eq('campaign_id', campaignId).in('id', characterIds);
  if (!characters || characters.length === 0) return errorResponse('notFound', 404, locale);
  const found = characters.map((character) => character.id);

  // RLS: DM roles read every party, owners the parties they receive
  const { data: parties, error } = await supabase
    .from('campaign_inventory_parties')
    .select(
      'character_id, wrapped_key, entry:campaign_inventory_entries!inner(id, author_id, author_role, status, distribution_id, dm_key_version, dm_wrapped_key, iv, ciphertext, signature, created_at)',
    )
    .eq('campaign_id', campaignId)
    .in('character_id', found);
  if (error) {
    console.error('[inventory] Loading failed:', error.message);
    return errorResponse('serverError', 500, locale);
  }

  const entries: StoredInventoryEntry[] = [];
  for (const party of parties ?? []) {
    const row = party.entry;
    const status = toInventoryStatus(row.status);
    const ownerWrappedKey = byteaToBase64(party.wrapped_key);
    const dmWrappedKey = byteaToBase64(row.dm_wrapped_key);
    const iv = byteaToBase64(row.iv);
    const ciphertext = byteaToBase64(row.ciphertext);
    const signature = byteaToBase64(row.signature);
    if (!status || !ownerWrappedKey || !dmWrappedKey || !iv || !ciphertext || !signature) continue;
    entries.push({
      id: row.id,
      characterId: party.character_id,
      authorId: row.author_id,
      authorRole: row.author_role === 'owner' ? 'owner' : 'dm',
      status,
      distributionId: row.distribution_id,
      dmKeyVersion: row.dm_key_version,
      dmWrappedKey,
      ownerWrappedKey,
      sealed: { iv, ciphertext, signature },
      createdAt: row.created_at,
    });
  }
  entries.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));

  const userIds = [...new Set([...characters.map((character) => character.owner_id), ...entries.map((entry) => entry.authorId)])];
  const { data: profiles } = await supabase.from('profiles').select('id, public_key_ed25519, public_key_mldsa, public_key_x25519, public_key_mlkem').in('id', userIds);
  const authors: Record<string, SigningPublicKeys> = {};
  for (const profile of profiles ?? []) {
    if (profile.public_key_ed25519 && profile.public_key_mldsa) {
      authors[profile.id] = { ed25519PublicKey: profile.public_key_ed25519, mldsaPublicKey: profile.public_key_mldsa };
    }
  }
  const owners: InventoryResponse['owners'] = {};
  for (const character of characters) {
    const profile = profiles?.find((entry) => entry.id === character.owner_id);
    owners[character.id] = {
      id: character.owner_id,
      publicKeys:
        profile?.public_key_x25519 && profile.public_key_mlkem ? { x25519PublicKey: profile.public_key_x25519, mlkemPublicKey: profile.public_key_mlkem } : null,
    };
  }
  const body: InventoryResponse = { entries, authors, owners };
  return json({ success: true, ...body });
};

export const POST: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale } = request;
  const campaignId = context.params.id ?? '';
  if (!UUID.test(campaignId)) return errorResponse('notFound', 404, locale);
  const body = await readJsonBody(context.request, MAX_BODY_BYTES);
  if (!body.ok) return errorResponse('invalidRequest', body.status, locale);
  const input = body.value as Record<string, unknown> | null;
  const toJson = (entry: InventoryEntryWrite): Json => ({
    characterId: entry.characterId,
    dmKeyVersion: entry.dmKeyVersion,
    dmWrappedKey: entry.dmWrappedKey,
    ownerWrappedKey: entry.ownerWrappedKey,
    iv: entry.iv,
    ciphertext: entry.ciphertext,
    signature: entry.signature,
  });

  if (input && 'exchange' in input) {
    if (Object.keys(input).length !== 1 || !isEntryWrite(input.exchange)) return errorResponse('invalidRequest', 400, locale);
    const { data, error } = await supabase.rpc('record_own_inventory_exchange', { p_campaign_id: campaignId, p_entry: toJson(input.exchange) });
    if (error) {
      if (error.code === '42501') return errorResponse('forbidden', 403, locale);
      console.error('[inventory] Recording an exchange failed:', error.message);
      return errorResponse('serverError', 500, locale);
    }
    return json({ success: true, ids: data ? [data] : [] });
  }

  const distributionId = input?.distributionId;
  if (
    !input ||
    !(distributionId === null || (typeof distributionId === 'string' && UUID.test(distributionId))) ||
    !Array.isArray(input.entries) ||
    input.entries.length === 0 ||
    input.entries.length > MAX_CHARACTERS ||
    !input.entries.every(isEntryWrite)
  ) {
    return errorResponse('invalidRequest', 400, locale);
  }

  const entries: Json = input.entries.map(toJson);
  const { data, error } = await supabase.rpc('record_inventory_changes', {
    p_campaign_id: campaignId,
    p_entries: entries,
    ...(distributionId ? { p_distribution_id: distributionId } : {}),
  });
  if (error) {
    if (error.code === '42501') return errorResponse('forbidden', 403, locale);
    if (error.code === '23514' || error.code === '22023') return errorResponse('invalidRequest', 400, locale);
    console.error('[inventory] Recording failed:', error.message);
    return errorResponse('serverError', 500, locale);
  }
  return json({ success: true, ids: data ?? [] });
};
