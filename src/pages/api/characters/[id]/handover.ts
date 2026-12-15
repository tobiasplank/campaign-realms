/**
 * POST /api/characters/<id>/handover: a DM role hands a created character to a
 * member with keys wrapped in the DM's browser.
 */
import type { APIRoute } from 'astro';
import { json, readJsonBody } from '../../../../lib/http';
import { base64ByteLength, toCharacterSection } from '../../../../lib/characters/wire';
import { characterRequest, characterWriteError, errorResponse, UUID } from '../../../../lib/characters/server';
import { CHARACTER_SECTIONS } from '../../../../lib/crypto/characterSections';
import { HYBRID_WRAPPED_BYTES } from '../../../../lib/crypto/keyWrap';
import { isWrapped } from '../../../../lib/campaign/inventoryEntryCheck';

/** At most this many inventory entries move along (the database function checks the same) */
const MAX_INVENTORY_ROWS = 1000;
const MAX_BODY_BYTES = 4_000 * (CHARACTER_SECTIONS.length + MAX_INVENTORY_ROWS) + 1_000;

/**
 * Hands the caller's character to another member of its campaign at once
 * (plan 20261214_plan_character_handover.md). The caller's browser wrapped
 * every section key and the key of every inventory entry of the character
 * for the new owner; the server stores wrapped keys only.
 * Body: `{ to, grants: [{ section, wrappedKey }], inventory: [{ entryId, wrappedKey }] }`
 */
export const POST: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale } = request;

  const characterId = context.params.id ?? '';
  if (!UUID.test(characterId)) return errorResponse('invalidRequest', 400, locale);

  const body = await readJsonBody(context.request, MAX_BODY_BYTES);
  if (!body.ok) return errorResponse(body.status === 413 ? 'bodyTooLarge' : 'invalidRequest', body.status, locale);
  const value = body.value;
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return errorResponse('invalidRequest', 400, locale);
  const { to, grants, inventory, ...rest } = value as Record<string, unknown>;
  if (Object.keys(rest).length > 0 || typeof to !== 'string' || !UUID.test(to)) return errorResponse('invalidRequest', 400, locale);
  if (!Array.isArray(grants) || grants.length === 0 || grants.length > CHARACTER_SECTIONS.length) return errorResponse('invalidRequest', 400, locale);
  if (!Array.isArray(inventory) || inventory.length > MAX_INVENTORY_ROWS) return errorResponse('invalidRequest', 400, locale);

  const cleanedGrants = [];
  const seen = new Set<string>();
  for (const entry of grants as unknown[]) {
    const grant = (entry ?? {}) as Record<string, unknown>;
    const section = toCharacterSection(grant.section);
    if (!section || seen.has(section) || Object.keys(grant).length !== 2) return errorResponse('invalidRequest', 400, locale);
    if (base64ByteLength(grant.wrappedKey, HYBRID_WRAPPED_BYTES) !== HYBRID_WRAPPED_BYTES) return errorResponse('invalidEnvelope', 400, locale);
    seen.add(section);
    cleanedGrants.push({ section, wrappedKey: grant.wrappedKey as string });
  }

  const cleanedInventory = [];
  for (const entry of inventory as unknown[]) {
    const row = (entry ?? {}) as Record<string, unknown>;
    if (Object.keys(row).length !== 2 || typeof row.entryId !== 'string' || !UUID.test(row.entryId) || !isWrapped(row.wrappedKey)) {
      return errorResponse('invalidRequest', 400, locale);
    }
    cleanedInventory.push({ entryId: row.entryId, wrappedKey: row.wrappedKey as string });
  }

  const { error } = await supabase.rpc('hand_over_character', {
    p_character_id: characterId,
    p_to: to,
    p_grants: cleanedGrants,
    p_inventory: cleanedInventory,
  });
  if (error) return characterWriteError(error, locale);
  return json({ success: true });
};
