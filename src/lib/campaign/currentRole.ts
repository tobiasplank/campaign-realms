/**
 * The role a member has right now, for the server's event streams: they stay
 * open for hours, while the role a page was rendered with may be gone.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { createSupabaseServiceClient } from '../supabase';
import type { CampaignRole } from '../../types/database.types';
import type { Database } from '../../types/supabase.generated';
import { campaignRoleOf } from './roles';

/** Null: no member. Throws when the database does not answer, which says nothing about the role. */
export async function readCampaignRole(db: SupabaseClient<Database>, campaignId: string, userId: string): Promise<CampaignRole | null> {
  const [campaign, member] = await Promise.all([
    db.from('campaigns').select('owner_id').eq('id', campaignId).maybeSingle(),
    db.from('campaign_members').select('role').eq('campaign_id', campaignId).eq('user_id', userId).maybeSingle(),
  ]);
  const error = campaign.error ?? member.error;
  if (error) throw error;
  return campaign.data ? campaignRoleOf(campaign.data.owner_id, userId, member.data?.role) : null;
}

/**
 * The same for a stream that is already open. Its request's own client must
 * not be used there: the sign-in in its cookies runs out after an hour, and
 * renewing it from a stream can't reach the browser, which would be signed
 * out later. The service client only reads the role of the account that
 * opened the stream ([SEC-4]).
 */
export async function readStreamRole(campaignId: string, userId: string): Promise<CampaignRole | null> {
  const service = createSupabaseServiceClient();
  if (!service) throw new Error('No service client');
  return readCampaignRole(service, campaignId, userId);
}
