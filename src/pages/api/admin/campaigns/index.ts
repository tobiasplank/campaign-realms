/**
 * GET /api/admin/campaigns: campaign list with owners, member counts and
 * storage use, for platform admins (plaintext metadata only, [SEC-1]).
 */
import type { APIRoute } from 'astro';
import { escapeLike } from '../../../../lib/validate';
import { errorCode } from '../../../../lib/api/errors';
import { adminRequest } from '../../../../lib/auth/admin';

export const GET: APIRoute = async ({ locals, url }) => {
  const gate = await adminRequest(locals);
  if (!gate.ok) return gate.response;
  const { db } = gate;
  const searchQuery = url.searchParams.get('q')?.trim() || '';

  try {
    let query = db
      .from('campaigns')
      .select('id, owner_id, title, description, is_suspended, suspension_reason, is_archived, created_at, updated_at')
      .order('created_at', { ascending: false })
      .limit(100);

    if (searchQuery) {
      query = query.ilike('title', `%${escapeLike(searchQuery.slice(0, 100))}%`);
    }

    const { data: campaigns, error } = await query;

    if (error) {
      return new Response(
        JSON.stringify({ success: false, error: 'fetchFailed', message: locals.t('api.admin.loadFailed') }),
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

    // One exact count per listed campaign (at most 100): a single unfiltered
    // select would stop at the PostgREST row limit and count wrong.
    const counts = await Promise.all(
      campaignIds.map(async (campaignId) => {
        const { count, error: countError } = await db
          .from('campaign_members')
          .select('campaign_id', { count: 'exact', head: true })
          .eq('campaign_id', campaignId);
        if (countError) console.warn('[Admin campaigns] Member count failed:', errorCode(countError));
        return [campaignId, count ?? 0] as const;
      })
    );
    for (const [campaignId, count] of counts) memberCountsMap.set(campaignId, count);

    const { data: usageRows } = campaignIds.length
      ? await db
          .from('storage_usage')
          .select('subject_id, text_bytes, media_bytes')
          .eq('subject_type', 'campaign')
          .in('subject_id', campaignIds)
      : { data: [] };
    const { data: mapRows } = campaignIds.length ? await db.from('campaign_map_usage').select('campaign_id, bytes').in('campaign_id', campaignIds) : { data: [] };
    const usage = new Map((usageRows ?? []).map((u) => [u.subject_id, u.text_bytes + u.media_bytes]));
    for (const row of mapRows ?? []) usage.set(row.campaign_id, (usage.get(row.campaign_id) ?? 0) + row.bytes);

    const enrichedCampaigns = (campaigns || []).map((c) => ({
      ...c,
      storage_bytes: usage.get(c.id) ?? 0,
      owner_username: ownersMap.get(c.owner_id)?.username || locals.t('api.admin.unknownOwner'),
      member_count: memberCountsMap.get(c.id) || 1, // at least owner
    }));

    return new Response(
      JSON.stringify({ campaigns: enrichedCampaigns }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    console.error('[Admin campaigns] Unexpected error:', errorCode(err));
    return new Response(
      JSON.stringify({ success: false, error: 'serverError', message: locals.t('api.serverError') }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
