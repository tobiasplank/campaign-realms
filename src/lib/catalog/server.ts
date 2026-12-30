/**
 * Campaigns whose content belongs to a user's catalog (plan section 7.6):
 * every campaign the user owns or is a member of, except as a guest. All of
 * them or an error, because the catalog drops what belongs to no campaign here.
 */
import { artSrcSet, campaignBanner } from '../art';
import { toAssetProxyUrl } from '../assets';
import { noteUnread } from '../characters/server';
import { campaignRoleOf } from '../campaign/roles';
import { hasCampaignRight } from '../rbac';
import type { createSupabaseServerClient } from '../supabase';
import type { CatalogCampaign } from './sync';

type ServerClient = ReturnType<typeof createSupabaseServerClient>;

/** The smallest painting of a campaign without a cover */
function smallBanner(id: string | null): string | undefined {
  const banner = campaignBanner(id);
  return banner ? artSrcSet(banner, 'webp').split(' ')[0] : undefined;
}

export async function loadCatalogCampaigns(supabase: ServerClient, userId: string): Promise<CatalogCampaign[]> {
  // RLS limits both queries to the caller's own memberships and campaigns
  const { data: memberRows, error: memberError } = await supabase.from('campaign_members').select('campaign_id, role').eq('user_id', userId);
  noteUnread(memberError);
  const memberIds = (memberRows ?? []).map((row) => row.campaign_id);
  const { data: campaignRows, error } = await supabase
    .from('campaigns')
    .select('id, public_id, title, owner_id, thumbnail_url, fallback_banner')
    .or(`owner_id.eq.${userId}${memberIds.length > 0 ? `,id.in.(${memberIds.join(',')})` : ''}`)
    .order('title');
  noteUnread(error);

  const campaigns: CatalogCampaign[] = [];
  for (const row of campaignRows ?? []) {
    const role = campaignRoleOf(row.owner_id, userId, memberRows?.find((member) => member.campaign_id === row.id)?.role);
    // Guests hold no content keys
    if (!role || !hasCampaignRight(role, 'play')) continue;
    campaigns.push({ id: row.id, publicId: row.public_id, title: row.title, role, picture: toAssetProxyUrl(row.thumbnail_url) ?? smallBanner(row.fallback_banner) });
  }
  return campaigns;
}
