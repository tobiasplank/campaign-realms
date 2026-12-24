/**
 * What a DM client needs to hand out the keys of content unlocked for
 * parties or single characters (plan section 7.9, phase 10b): the campaign's
 * characters with their players, the accepted party memberships and the
 * players' public encryption keys.
 *
 * Players get the same for the parties one of their characters is an active
 * member of, so they can address comments to a party (phase P4c). They see
 * no other characters or memberships.
 *
 * Public keys are public; the response only saves the client from asking
 * for each player separately.
 */
import type { APIRoute } from 'astro';
import { json } from '../../../../lib/http';
import { contentError, contentRequest } from '../../../../lib/campaignContent/server';
import { campaignRoleOf } from '../../../../lib/campaign/roles';
import { hasCampaignRight, isCampaignDm } from '../../../../lib/rbac';
import type { UnlockRecipientsResponse } from '../../../../lib/campaignContent/unlocks';

export const GET: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId, userId } = request;

  const [{ data: campaign }, { data: member }] = await Promise.all([
    supabase.from('campaigns').select('owner_id').eq('id', campaignId).maybeSingle(),
    supabase.from('campaign_members').select('role').eq('campaign_id', campaignId).eq('user_id', userId).maybeSingle(),
  ]);
  const role = campaign ? campaignRoleOf(campaign.owner_id, userId, member?.role) : null;
  const dm = isCampaignDm(role);
  if (!campaign || !hasCampaignRight(role, 'play')) return contentError('forbidden', 403, locale);

  const [{ data: characters, error: characterError }, { data: memberships, error: membershipError }] = await Promise.all([
    supabase.from('characters').select('id, owner_id').eq('campaign_id', campaignId).eq('kind', 'pc'),
    supabase.from('campaign_party_members').select('party_id, character_id, status').eq('campaign_id', campaignId),
  ]);
  if (characterError || membershipError) return contentError('loadFailed', 500, locale);

  let shownCharacters = characters ?? [];
  let shownMemberships = memberships ?? [];
  if (!dm) {
    const own = new Set(shownCharacters.filter((row) => row.owner_id === userId).map((row) => row.id));
    const parties = new Set(shownMemberships.filter((row) => row.status === 'active' && own.has(row.character_id)).map((row) => row.party_id));
    shownMemberships = shownMemberships.filter((row) => row.status === 'active' && parties.has(row.party_id));
    const inParties = new Set(shownMemberships.map((row) => row.character_id));
    shownCharacters = shownCharacters.filter((row) => inParties.has(row.id));
  }

  const owners = new Set(shownCharacters.map((row) => row.owner_id));
  if (dm) {
    // Documents may be with members who have no character (any more): a new key must reach them too
    const { data: members, error: memberError } = await supabase.from('campaign_members').select('user_id').eq('campaign_id', campaignId);
    if (memberError) return contentError('loadFailed', 500, locale);
    for (const row of members) owners.add(row.user_id);
  }
  const { data: profiles, error: profileError } = owners.size
    ? await supabase.from('profiles').select('id, public_key_x25519, public_key_mlkem').in('id', [...owners])
    : { data: [], error: null };
  if (profileError) return contentError('loadFailed', 500, locale);

  const body: UnlockRecipientsResponse = {
    characters: shownCharacters.map((row) => ({ characterId: row.id, ownerId: row.owner_id })),
    memberships: shownMemberships.map((row) => ({ partyId: row.party_id, characterId: row.character_id, status: row.status })),
    publicKeys: (profiles ?? []).flatMap((row) =>
      row.public_key_x25519 && row.public_key_mlkem ? [{ userId: row.id, publicKeys: { x25519PublicKey: row.public_key_x25519, mlkemPublicKey: row.public_key_mlkem } }] : [],
    ),
  };
  return json({ success: true, ...body });
};
