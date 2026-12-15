/**
 * POST /api/characters/<id>/assign: brings an own character into a campaign.
 */
import type { APIRoute } from 'astro';
import { json, readJsonObject } from '../../../../lib/http';
import { objectWith } from '../../../../lib/validate';
import { base64ByteLength, toCharacterSection } from '../../../../lib/characters/wire';
import { characterRequest, characterWriteError, errorResponse, UUID } from '../../../../lib/characters/server';
import { HYBRID_WRAPPED_BYTES, SYMMETRIC_WRAPPED_BYTES } from '../../../../lib/crypto/keyWrap';

const MAX_BODY_BYTES = 16_000;
const RECIPIENT_LAYOUT = { campaign: SYMMETRIC_WRAPPED_BYTES, campaign_gm: HYBRID_WRAPPED_BYTES } as const;

/**
 * Assigns the caller's character to a campaign (plan section 6.10).
 * Body: `{ campaignId, grants: [{ section, recipientKind, campaignKeyVersion, wrappedKey }] }`
 * The card goes to the campaign key, the sheet to the DM public key. The
 * database function checks ownership, membership, keys and that the
 * character is not assigned yet, under a row lock.
 */
export const POST: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale } = request;

  const characterId = context.params.id ?? '';
  if (!UUID.test(characterId)) return errorResponse('invalidRequest', 400, locale);

  const body = await readJsonObject(context.request, ['campaignId', 'grants'], MAX_BODY_BYTES);
  if (!body.ok) return errorResponse(body.status === 413 ? 'bodyTooLarge' : 'invalidRequest', body.status, locale);
  const { campaignId, grants } = body.value;
  if (typeof campaignId !== 'string' || !UUID.test(campaignId) || !Array.isArray(grants) || grants.length === 0 || grants.length > 3) {
    return errorResponse('invalidRequest', 400, locale);
  }

  const cleaned = [];
  for (const entry of grants as unknown[]) {
    const grant = objectWith(entry, ['section', 'recipientKind', 'campaignKeyVersion', 'wrappedKey']);
    if (!grant) return errorResponse('invalidRequest', 400, locale);
    const section = toCharacterSection(grant.section);
    const kind = grant.recipientKind;
    if (!section || (kind !== 'campaign' && kind !== 'campaign_gm')) return errorResponse('invalidRequest', 400, locale);
    if (!Number.isInteger(grant.campaignKeyVersion) || (grant.campaignKeyVersion as number) < 1) return errorResponse('invalidRequest', 400, locale);
    if (base64ByteLength(grant.wrappedKey, RECIPIENT_LAYOUT[kind]) !== RECIPIENT_LAYOUT[kind]) return errorResponse('invalidEnvelope', 400, locale);
    cleaned.push({ section, recipientKind: kind, campaignKeyVersion: grant.campaignKeyVersion as number, wrappedKey: grant.wrappedKey as string });
  }

  const { error } = await supabase.rpc('assign_character', {
    p_character_id: characterId,
    p_campaign_id: campaignId,
    p_grants: cleaned,
  });
  if (error) return characterWriteError(error, locale);
  return json({ success: true });
};
