/**
 * What a DM client needs to hand out the keys of content unlocked for
 * parties or single characters (plan section 7.9, phase 10b): the campaign's
 * characters with their players, the accepted party memberships and the
 * players' public encryption keys.
 *
 * Players get the same for their own characters and the parties one of them is
 * an active member of, so they can address comments to a party (phase P4c).
 * They see no other characters or memberships.
 *
 * Public keys are public; the response only saves the client from asking
 * for each player separately.
 */
import type { APIRoute } from 'astro';
import { json } from '../../../../lib/http';
import { logApiError } from '../../../../lib/api/errors';
import { allPages, idChunks } from '../../../../lib/api/paging';
import { contentError, contentRequest } from '../../../../lib/campaignContent/server';
import { recipientsForPlayer } from '../../../../lib/campaignContent/recipientsShown';
import { campaignRoleOf } from '../../../../lib/campaign/roles';
import { hasCampaignRight, isCampaignDm } from '../../../../lib/rbac';
import type { UnlockRecipientsResponse } from '../../../../lib/campaignContent/unlocks';

export const GET: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId, userId } = request;

  const [{ data: campaign, error: campaignError }, { data: member, error: roleError }] = await Promise.all([
    supabase.from('campaigns').select('owner_id').eq('id', campaignId).maybeSingle(),
    supabase.from('campaign_members').select('role').eq('campaign_id', campaignId).eq('user_id', userId).maybeSingle(),
  ]);
  if (campaignError || roleError) {
    logApiError('content', 'Loading the campaign failed', campaignError ?? roleError);
    return contentError('loadFailed', 500, locale);
  }
  const role = campaign ? campaignRoleOf(campaign.owner_id, userId, member?.role) : null;
  const dm = isCampaignDm(role);
  if (!campaign || !hasCampaignRight(role, 'play')) return contentError('forbidden', 403, locale);

  // Whoever is missing here loses access with the next change of a key: every row, or none
  const [characters, memberships] = await Promise.all([
    allPages('content', (from, to) => supabase.from('characters').select('id, owner_id').eq('campaign_id', campaignId).eq('kind', 'pc').order('id').range(from, to)),
    allPages('content', (from, to) => supabase.from('campaign_party_members').select('party_id, character_id, status').eq('campaign_id', campaignId).order('party_id').order('character_id').range(from, to)),
  ]);
  if (!characters || !memberships) return contentError('loadFailed', 500, locale);

  const { characters: shownCharacters, memberships: shownMemberships } = dm
    ? { characters, memberships }
    : recipientsForPlayer(characters, memberships, userId);

  const owners = new Set(shownCharacters.map((row) => row.owner_id));
  if (dm) {
    // Documents may be with members who have no character (any more): a new key must reach them too
    const members = await allPages('content', (from, to) => supabase.from('campaign_members').select('user_id').eq('campaign_id', campaignId).order('user_id').range(from, to));
    if (!members) return contentError('loadFailed', 500, locale);
    for (const row of members) owners.add(row.user_id);
  }
  const profiles = await Promise.all(idChunks([...owners]).map((ids) => allPages('content', (from, to) => supabase.from('profiles').select('id, public_key_x25519, public_key_mlkem').in('id', ids).order('id').range(from, to))));
  if (profiles.includes(null)) return contentError('loadFailed', 500, locale);

  const body: UnlockRecipientsResponse = {
    characters: shownCharacters.map((row) => ({ characterId: row.id, ownerId: row.owner_id })),
    memberships: shownMemberships.map((row) => ({ partyId: row.party_id, characterId: row.character_id, status: row.status })),
    publicKeys: profiles.flatMap((rows) => rows ?? []).flatMap((row) =>
      row.public_key_x25519 && row.public_key_mlkem ? [{ userId: row.id, publicKeys: { x25519PublicKey: row.public_key_x25519, mlkemPublicKey: row.public_key_mlkem } }] : [],
    ),
  };
  return json({ success: true, ...body });
};
