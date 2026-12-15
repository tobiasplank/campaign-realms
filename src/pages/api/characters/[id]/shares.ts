/**
 * POST /api/characters/<id>/shares: grants section keys to other members or
 * the DM key.
 */
import type { APIRoute } from 'astro';
import { json, readJsonObject } from '../../../../lib/http';
import { base64ByteLength, base64ToBytea, OPTIONAL_SHARES, PLAY_STATE_SHARE } from '../../../../lib/characters/wire';
import { characterRequest, characterWriteError, errorResponse, UUID } from '../../../../lib/characters/server';
import { HYBRID_WRAPPED_BYTES, SYMMETRIC_WRAPPED_BYTES } from '../../../../lib/crypto/keyWrap';

const MAX_BODY_BYTES = 4_000;
const RECIPIENT_LAYOUT = { campaign: SYMMETRIC_WRAPPED_BYTES, campaign_gm: HYBRID_WRAPPED_BYTES } as const;

/**
 * Switches a sharing toggle on (plan section 6.3): the owner grants the
 * sheet to all members or the story to the DM roles; the owner's client
 * grants the play state to the DM roles by itself.
 * Body: `{ section, recipientKind, campaignKeyVersion, wrappedKey }`
 * Switching off re-encrypts the character (POST /reshare). The grant
 * trigger checks campaign, key versions and the owner.
 */
export const POST: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale } = request;

  const characterId = context.params.id ?? '';
  if (!UUID.test(characterId)) return errorResponse('invalidRequest', 400, locale);

  const body = await readJsonObject(context.request, ['section', 'recipientKind', 'campaignKeyVersion', 'wrappedKey'], MAX_BODY_BYTES);
  if (!body.ok) return errorResponse(body.status === 413 ? 'bodyTooLarge' : 'invalidRequest', body.status, locale);
  const { section, recipientKind, campaignKeyVersion, wrappedKey } = body.value;
  const share = [...OPTIONAL_SHARES, PLAY_STATE_SHARE].find((candidate) => candidate.section === section && candidate.recipientKind === recipientKind);
  if (!share || !Number.isInteger(campaignKeyVersion) || (campaignKeyVersion as number) < 1) return errorResponse('invalidRequest', 400, locale);
  const layout = RECIPIENT_LAYOUT[share.recipientKind];
  if (base64ByteLength(wrappedKey, layout) !== layout) return errorResponse('invalidEnvelope', 400, locale);

  const { data: character } = await supabase.from('characters').select('key_version, campaign_id').eq('id', characterId).maybeSingle();
  if (!character) return errorResponse('notFound', 404, locale);
  if (!character.campaign_id) return errorResponse('notAssigned', 409, locale);

  const { error } = await supabase.from('character_key_grants').insert({
    character_id: characterId,
    owner_id: request.userId,
    section: share.section,
    key_version: character.key_version,
    recipient_kind: share.recipientKind,
    recipient_id: character.campaign_id,
    campaign_key_version: campaignKeyVersion as number,
    wrapped_key: base64ToBytea(wrappedKey as string),
  });
  if (error) return characterWriteError(error, locale);
  return json({ success: true });
};
