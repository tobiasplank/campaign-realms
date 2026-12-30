/**
 * Server read of the requests that wait for an owner's answer (plan
 * documentation/20261221_plan_next_stage/03_roles.md, section 4), for the
 * dialog on the dashboard and on every campaign page. RLS shows requests to
 * the DMs of the campaign; the caller passes only campaigns the reader owns.
 */
import type { createSupabaseServerClient } from '../supabase';
import { logApiError } from '../api/errors';
import type { OwnerCrownRequest } from './crowns';

export async function loadOwnerCrownRequests(supabase: ReturnType<typeof createSupabaseServerClient>, owned: readonly { id: string; title: string }[]): Promise<OwnerCrownRequest[] | null> {
  if (owned.length === 0) return [];
  const { data, error } = await supabase
    .from('campaign_crown_requests')
    .select('campaign_id, requester_id, absent_days, due_at')
    .in('campaign_id', owned.map((campaign) => campaign.id))
    .is('ended_at', null)
    .not('mailed_at', 'is', null);
  if (error) {
    logApiError('crowns', 'Loading the requests failed', error);
    return null;
  }
  if (data.length === 0) return [];
  const { data: people, error: unnamed } = await supabase.from('profiles').select('id, display_name, username').in('id', data.map((row) => row.requester_id));
  // Without a name the owner can keep the crown, but not hand it over
  if (unnamed) logApiError('crowns', 'Loading the names failed', unnamed);
  return data.map((row) => {
    const person = people?.find((candidate) => candidate.id === row.requester_id);
    return {
      campaignId: row.campaign_id,
      title: owned.find((campaign) => campaign.id === row.campaign_id)?.title ?? '',
      requesterId: row.requester_id,
      requesterName: person?.display_name || person?.username || '',
      absentDays: row.absent_days,
      dueAt: row.due_at,
    };
  });
}
