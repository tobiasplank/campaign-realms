/**
 * Party memberships of a campaign (plan section 7.10, phase 10d). Party names
 * are encrypted campaign content of kind 'party' and go through the content
 * API; this route only handles who is in which party.
 *
 * GET     the memberships the caller may see (RLS: campaign members)
 * POST    { partyId, characterId }: DM roles add a character, players ask for
 *         their own (the trigger stores a player's insert as 'requested')
 * PATCH   { partyId, characterId }: DM roles accept a request; 409 when none
 *         waits any more (answered or withdrawn)
 * DELETE  { partyId, characterId }: DM roles remove; players take their own
 *         character out or withdraw a request. With `onlyRequest: true` it
 *         declines: 409 when the character is a member by now or gone
 */
import type { APIRoute } from 'astro';
import { translate, type Locale } from '../../../../i18n';
import { ALREADY_DECIDED } from '../../../../lib/campaign/alreadyDecided';
import { json, readJsonOrNull } from '../../../../lib/http';
import { hasOnly, isObject } from '../../../../lib/validate';
import { UUID } from '../../../../lib/characters/server';
import { contentError, contentRequest, contentWriteError } from '../../../../lib/campaignContent/server';
import { toPartyMemberStatus } from '../../../../types/database.types';
import type { PartyMembership } from '../../../../lib/campaign/parties';

const COLUMNS = 'party_id, character_id, status, created_at';

const decided = (locale: Locale): Response => json({ success: false, code: ALREADY_DECIDED, error: translate(locale, 'ui.alreadyDecided') }, 409);

function toMembership(row: { party_id: string; character_id: string; status: string; created_at: string }): PartyMembership | null {
  const status = toPartyMemberStatus(row.status);
  return status ? { partyId: row.party_id, characterId: row.character_id, status, createdAt: row.created_at } : null;
}

/** Reads `{ partyId, characterId }` from the body; null when malformed */
async function target(request: Request, optional: readonly string[] = []): Promise<{ partyId: string; characterId: string; onlyRequest: boolean } | null> {
  const body = await readJsonOrNull(request);
  if (!isObject(body) || !hasOnly(body, ['partyId', 'characterId', ...optional]) || typeof body.partyId !== 'string' || typeof body.characterId !== 'string') return null;
  if (!UUID.test(body.partyId) || !UUID.test(body.characterId)) return null;
  if (body.onlyRequest !== undefined && typeof body.onlyRequest !== 'boolean') return null;
  return { partyId: body.partyId, characterId: body.characterId, onlyRequest: body.onlyRequest === true };
}

export const GET: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;
  const { data, error } = await supabase.from('campaign_party_members').select(COLUMNS).eq('campaign_id', campaignId).order('created_at');
  if (error) {
    console.error('[parties] Loading memberships failed:', error.code);
    return contentError('loadFailed', 500, locale);
  }
  const memberships = (data ?? []).map(toMembership).filter((row): row is PartyMembership => row !== null);
  return json({ success: true, memberships });
};

export const POST: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;
  const body = await target(context.request);
  if (!body) return contentError('invalidRequest', 400, locale);
  // campaign_id and status are set by the trigger from the party and the caller's role
  const { data, error } = await supabase
    .from('campaign_party_members')
    .insert({ party_id: body.partyId, character_id: body.characterId, campaign_id: campaignId, status: 'active' })
    .select(COLUMNS)
    .single();
  if (error) return contentWriteError(error, locale);
  return json({ success: true, membership: toMembership(data) });
};

export const PATCH: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;
  const body = await target(context.request);
  if (!body) return contentError('invalidRequest', 400, locale);
  const { data, error } = await supabase
    .from('campaign_party_members')
    .update({ status: 'active' })
    .eq('campaign_id', campaignId)
    .eq('party_id', body.partyId)
    .eq('character_id', body.characterId)
    .eq('status', 'requested')
    .select(COLUMNS)
    .maybeSingle();
  if (error) return contentWriteError(error, locale);
  if (!data) return decided(locale);
  return json({ success: true, membership: toMembership(data) });
};

export const DELETE: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;
  const body = await target(context.request, ['onlyRequest']);
  if (!body) return contentError('invalidRequest', 400, locale);
  const rows = supabase
    .from('campaign_party_members')
    .delete()
    .eq('campaign_id', campaignId)
    .eq('party_id', body.partyId)
    .eq('character_id', body.characterId);
  const { data, error } = await (body.onlyRequest ? rows.eq('status', 'requested') : rows).select('party_id');
  if (error) return contentWriteError(error, locale);
  if (body.onlyRequest && !data.length) return decided(locale);
  if (!data?.length) return contentError('forbidden', 403, locale);
  return json({ success: true });
};
