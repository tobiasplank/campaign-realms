/**
 * Campaigns whose content belongs to a user's catalog (plan section 7.6):
 * every campaign the user owns or is a member of, except as a guest.
 */
import { campaignRoleOf } from '../campaign/roles';
import { hasCampaignRight } from '../rbac';
import type { createSupabaseServerClient } from '../supabase';
import type { CatalogCampaign } from './sync';

type ServerClient = ReturnType<typeof createSupabaseServerClient>;

export async function loadCatalogCampaigns(supabase: ServerClient, userId: string): Promise<CatalogCampaign[]> {
  // RLS limits both queries to the caller's own memberships and campaigns
  const { data: memberRows } = await supabase.from('campaign_members').select('campaign_id, role').eq('user_id', userId);
  const memberIds = (memberRows ?? []).map((row) => row.campaign_id);
  const { data: campaignRows } = await supabase
    .from('campaigns')
    .select('id, public_id, title, owner_id')
    .or(`owner_id.eq.${userId}${memberIds.length > 0 ? `,id.in.(${memberIds.join(',')})` : ''}`)
    .order('title');

  const campaigns: CatalogCampaign[] = [];
  for (const row of campaignRows ?? []) {
    const role = campaignRoleOf(row.owner_id, userId, memberRows?.find((member) => member.campaign_id === row.id)?.role);
    // Guests hold no content keys
    if (!role || !hasCampaignRight(role, 'play')) continue;
    campaigns.push({ id: row.id, publicId: row.public_id, title: row.title, role });
  }
  return campaigns;
}
