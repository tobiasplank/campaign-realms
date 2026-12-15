/**
 * Party leaders, votes and inactive characters and parties (plan
 * documentation/20261211_plan_campaign_dashboard_modules.md, section 3).
 *
 * GET   settings, votes and inactive characters of the campaign (RLS: members)
 * POST  one change; the security definer functions check who may make it:
 *       { action: 'vote', partyId, voterCharacterId, choiceCharacterId | null }
 *       { action: 'withdrawVote', partyId, voterCharacterId }
 *       { action: 'appoint', partyId, characterId | null }        DM roles
 *       { action: 'deputy', partyId, characterId | null }         DM roles or the leader
 *       { action: 'characterInactive', characterId, inactive }    DM roles
 *       { action: 'partyInactive', partyId, inactive }            DM roles
 */
import type { APIRoute } from 'astro';
import { json, readJsonOrNull } from '../../../../lib/http';
import { UUID } from '../../../../lib/characters/server';
import { hasOnly, objectWith } from '../../../../lib/validate';
import { contentError, contentRequest } from '../../../../lib/campaignContent/server';
import type { PartySettings, Roster, RosterAction } from '../../../../lib/campaign/roster';
import { limitErrorResponse } from '../../../../lib/storage/media';

const isId = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);
const isIdOrNull = (value: unknown): value is string | null => value === null || isId(value);

/** Reads one change from the body; null when malformed */
function parseAction(body: unknown): RosterAction | null {
  const value = objectWith(body, ['action', 'partyId', 'voterCharacterId', 'choiceCharacterId', 'characterId', 'inactive']);
  if (!value) return null;
  const only = (...keys: string[]) => hasOnly(value, ['action', ...keys]);
  switch (value.action) {
    case 'vote':
      return only('partyId', 'voterCharacterId', 'choiceCharacterId') && isId(value.partyId) && isId(value.voterCharacterId) && isIdOrNull(value.choiceCharacterId)
        ? { action: 'vote', partyId: value.partyId, voterCharacterId: value.voterCharacterId, choiceCharacterId: value.choiceCharacterId }
        : null;
    case 'withdrawVote':
      return only('partyId', 'voterCharacterId') && isId(value.partyId) && isId(value.voterCharacterId) ? { action: 'withdrawVote', partyId: value.partyId, voterCharacterId: value.voterCharacterId } : null;
    case 'appoint':
      return only('partyId', 'characterId') && isId(value.partyId) && isIdOrNull(value.characterId) ? { action: 'appoint', partyId: value.partyId, characterId: value.characterId } : null;
    case 'deputy':
      return only('partyId', 'characterId') && isId(value.partyId) && isIdOrNull(value.characterId) ? { action: 'deputy', partyId: value.partyId, characterId: value.characterId } : null;
    case 'characterInactive':
      return only('characterId', 'inactive') && isId(value.characterId) && typeof value.inactive === 'boolean' ? { action: 'characterInactive', characterId: value.characterId, inactive: value.inactive } : null;
    case 'partyInactive':
      return only('partyId', 'inactive') && isId(value.partyId) && typeof value.inactive === 'boolean' ? { action: 'partyInactive', partyId: value.partyId, inactive: value.inactive } : null;
    default:
      return null;
  }
}

const toSource = (value: string | null): PartySettings['leaderSource'] => (value === 'dm' || value === 'vote' ? value : null);

export const GET: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;
  const [settings, votes, inactive] = await Promise.all([
    supabase.from('campaign_party_settings').select('party_id, inactive_since, leader_character_id, leader_source, leader_since, deputy_character_id').eq('campaign_id', campaignId),
    supabase.from('campaign_party_votes').select('party_id, voter_character_id, choice_character_id').eq('campaign_id', campaignId),
    supabase.from('campaign_inactive_characters').select('character_id').eq('campaign_id', campaignId),
  ]);
  const error = settings.error ?? votes.error ?? inactive.error;
  if (error) {
    console.error('[roster] Loading failed:', error.code);
    return contentError('loadFailed', 500, locale);
  }
  const roster: Roster = {
    settings: (settings.data ?? []).map((row) => ({
      partyId: row.party_id,
      inactiveSince: row.inactive_since,
      leaderCharacterId: row.leader_character_id,
      leaderSource: toSource(row.leader_source),
      leaderSince: row.leader_since,
      deputyCharacterId: row.deputy_character_id,
    })),
    votes: (votes.data ?? []).map((row) => ({ partyId: row.party_id, voterCharacterId: row.voter_character_id, choiceCharacterId: row.choice_character_id })),
    inactiveCharacters: (inactive.data ?? []).map((row) => row.character_id),
  };
  return json({ success: true, roster });
};

export const POST: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale } = request;
  const change = parseAction(await readJsonOrNull(context.request));
  if (!change) return contentError('invalidRequest', 400, locale);

  const { error } = await (() => {
    switch (change.action) {
      case 'vote':
        // "No leader" is a vote without a choice
        return supabase.rpc('cast_party_vote', {
          p_party_id: change.partyId,
          p_voter_character_id: change.voterCharacterId,
          ...(change.choiceCharacterId ? { p_choice_character_id: change.choiceCharacterId } : {}),
        });
      case 'withdrawVote':
        return supabase.rpc('cast_party_vote', { p_party_id: change.partyId, p_voter_character_id: change.voterCharacterId, p_withdraw: true });
      case 'appoint':
        return supabase.rpc('appoint_party_leader', { p_party_id: change.partyId, ...(change.characterId ? { p_character_id: change.characterId } : {}) });
      case 'deputy':
        return supabase.rpc('appoint_party_deputy', { p_party_id: change.partyId, ...(change.characterId ? { p_character_id: change.characterId } : {}) });
      case 'characterInactive':
        return supabase.rpc('set_character_inactive', { p_character_id: change.characterId, p_inactive: change.inactive });
      case 'partyInactive':
        return supabase.rpc('set_party_inactive', { p_party_id: change.partyId, p_inactive: change.inactive });
    }
  })();
  if (error) {
    const limit = limitErrorResponse(error, locale);
    if (limit) return limit;
    if (error.code === '42501') return contentError('forbidden', 403, locale);
    if (error.code === '23514') return contentError('invalidRequest', 409, locale);
    console.error('[roster] Change failed:', error.code);
    return contentError('saveFailed', 500, locale);
  }
  return json({ success: true });
};
