/**
 * Quest acceptance (phase Q2). Plaintext ids only: quest, accepting
 * character, party. The database functions check who may accept (the
 * player of the character; for parties its leader or deputy, or DM roles)
 * and that the caller can open the quest.
 *
 * GET                                  acceptances of the campaign
 * POST { questId, characterId?, partyId? }  accept
 * DELETE ?quest=<uuid>                 DM roles withdraw an acceptance
 */
import type { APIRoute } from 'astro';
import { json } from '../../../../lib/http';
import { contentError, contentRequest, contentWriteError } from '../../../../lib/campaignContent/server';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const optionalId = (value: unknown): string | null | undefined => (value === null || value === undefined ? null : typeof value === 'string' && UUID.test(value) ? value : undefined);

export const GET: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;
  const { data, error } = await supabase
    .from('campaign_quest_acceptances')
    .select('quest_id, character_id, party_id, accepted_by, created_at')
    .eq('campaign_id', campaignId)
    .order('created_at', { ascending: true })
    .limit(1000);
  if (error) {
    console.error('[quests] Loading acceptances failed:', error.code, error.message);
    return contentError('loadFailed', 500, locale);
  }
  return json({
    acceptances: (data ?? []).map((row) => ({ questId: row.quest_id, characterId: row.character_id, partyId: row.party_id, acceptedBy: row.accepted_by, createdAt: row.created_at })),
  });
};

export const POST: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale } = request;
  const body = (await context.request.json().catch(() => null)) as Record<string, unknown> | null;
  const questId = body?.questId;
  const characterId = optionalId(body?.characterId);
  const partyId = optionalId(body?.partyId);
  if (typeof questId !== 'string' || !UUID.test(questId) || characterId === undefined || partyId === undefined) return contentError('invalidRequest', 400, locale);
  const { error } = await supabase.rpc('accept_quest', { p_quest_id: questId, ...(characterId ? { p_character_id: characterId } : {}), ...(partyId ? { p_party_id: partyId } : {}) });
  if (error) {
    if (error.details === 'quest_accepted') return json({ error: 'accepted', code: 'quest_accepted' }, 409);
    if (error.details === 'not_party_leader') return json({ error: 'forbidden', code: 'not_party_leader' }, 403);
    return contentWriteError(error, locale);
  }
  return json({ success: true });
};

export const DELETE: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale } = request;
  const questId = context.url.searchParams.get('quest') ?? '';
  if (!UUID.test(questId)) return contentError('invalidRequest', 400, locale);
  const { error } = await supabase.rpc('withdraw_quest_acceptance', { p_quest_id: questId });
  if (error) return contentWriteError(error, locale);
  return json({ success: true });
};
