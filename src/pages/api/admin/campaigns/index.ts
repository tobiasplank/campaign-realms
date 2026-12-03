import type { APIRoute } from 'astro';
import { createSupabaseServiceClient } from '../../../../lib/supabase';

export const GET: APIRoute = async ({ locals, url }) => {
  if (!locals.user?.isAdmin) {
    return new Response(
      JSON.stringify({ error: 'forbidden' }),
      { status: 403, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const serviceClient = createSupabaseServiceClient();
  const db = serviceClient || locals.supabase;
  const searchQuery = url.searchParams.get('q')?.trim() || '';

  try {
    let query = db
      .from('campaigns')
      .select('id, owner_id, title, description, max_seats, is_suspended, suspension_reason, is_archived, created_at, updated_at')
      .order('created_at', { ascending: false })
      .limit(100);

    if (searchQuery) {
      query = query.ilike('title', `%${searchQuery}%`);
    }

    const { data: campaigns, error } = await query;

    if (error) {
      return new Response(
        JSON.stringify({ error: 'fetchFailed', details: error.message }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Enrich with owner information and member counts (Zero-Knowledge: counts only, no member identity leakage)
    const ownerIds = Array.from(new Set((campaigns || []).map((c) => c.owner_id)));
    const ownersMap = new Map<string, { username: string }>();

    if (ownerIds.length > 0) {
      const { data: owners } = await db
        .from('profiles')
        .select('id, username')
        .in('id', ownerIds);

      if (owners) {
        owners.forEach((o) => ownersMap.set(o.id, { username: o.username }));
      }
    }

    // Fetch member count aggregate per campaign
    const campaignIds = (campaigns || []).map((c) => c.id);
    const memberCountsMap = new Map<string, number>();

    if (campaignIds.length > 0) {
      const { data: members } = await db
        .from('campaign_members')
        .select('campaign_id');

      if (members) {
        members.forEach((m) => {
          const current = memberCountsMap.get(m.campaign_id) || 0;
          memberCountsMap.set(m.campaign_id, current + 1);
        });
      }
    }

    const { data: usageRows } = campaignIds.length
      ? await db
          .from('storage_usage')
          .select('subject_id, text_bytes, media_bytes')
          .eq('subject_type', 'campaign')
          .in('subject_id', campaignIds)
      : { data: [] };
    const usage = new Map((usageRows ?? []).map((u) => [u.subject_id, u.text_bytes + u.media_bytes]));

    const enrichedCampaigns = (campaigns || []).map((c) => ({
      ...c,
      storage_bytes: usage.get(c.id) ?? 0,
      owner_username: ownersMap.get(c.owner_id)?.username || 'Unknown',
      member_count: memberCountsMap.get(c.id) || 1, // at least owner
    }));

    return new Response(
      JSON.stringify({ campaigns: enrichedCampaigns }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ error: 'serverError', details: err?.message }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
