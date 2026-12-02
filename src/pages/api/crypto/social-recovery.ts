import type { APIRoute } from 'astro';
import { createSupabaseServerClient } from '../../../lib/supabase';
import { calculateCampaignThreshold, MIN_SOCIAL_RECOVERY_PARTICIPANTS } from '../../../lib/crypto/shamir';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const GET: APIRoute = async (context) => {
  const supabase = createSupabaseServerClient(context);
  const {
    data: { user: currentUser },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !currentUser) {
    return new Response(
      JSON.stringify({ success: false, error: 'Unauthenticated' }),
      { status: 401, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const url = new URL(context.request.url);
  const specificCampaignId = url.searchParams.get('campaignId');

  try {
    // 1. Fetch campaigns where user is a member
    const { data: memberRows, error: memberError } = await supabase
      .from('campaign_members')
      .select('campaign_id, role')
      .eq('user_id', currentUser.id);

    if (memberError) {
      throw memberError;
    }

    const memberCampaignIds = memberRows ? memberRows.map((m) => m.campaign_id) : [];

    // Query campaigns owned by or participated by the user
    let campaignsQuery = supabase
      .from('campaigns')
      .select('id, title, owner_id');

    if (specificCampaignId) {
      if (!UUID_REGEX.test(specificCampaignId)) {
        return new Response(
          JSON.stringify({ success: false, error: 'Invalid campaignId (must be a valid UUID)' }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }
      campaignsQuery = campaignsQuery.eq('id', specificCampaignId);
    } else {
      campaignsQuery = campaignsQuery.or(
        `owner_id.eq.${currentUser.id}${memberCampaignIds.length > 0 ? `,id.in.(${memberCampaignIds.join(',')})` : ''}`
      );
    }

    const { data: campaignsData, error: campaignsError } = await campaignsQuery;
    if (campaignsError) {
      throw campaignsError;
    }

    // 2. For each campaign, retrieve members count and user settings
    const campaignSummaries = [];

    if (campaignsData && campaignsData.length > 0) {
      const campaignIds = campaignsData.map((c) => c.id);

      // Fetch all member rows for these campaigns to count participants
      const { data: allMembers, error: allMembersError } = await supabase
        .from('campaign_members')
        .select('campaign_id, user_id, role')
        .in('campaign_id', campaignIds);

      if (allMembersError) {
        throw allMembersError;
      }

      // Fetch social recovery settings for this user in these campaigns
      const { data: userSettings, error: settingsError } = await supabase
        .from('campaign_social_recovery_settings')
        .select('*')
        .eq('user_id', currentUser.id)
        .in('campaign_id', campaignIds);

      if (settingsError) {
        throw settingsError;
      }

      for (const camp of campaignsData) {
        // Collect all distinct participants (members + owner)
        const participants = new Set<string>();
        if (camp.owner_id) participants.add(camp.owner_id);

        const campMembers = allMembers?.filter((m) => m.campaign_id === camp.id) || [];
        campMembers.forEach((m) => participants.add(m.user_id));

        const totalParticipants = participants.size;
        const thresholdInfo = calculateCampaignThreshold(totalParticipants);

        const myMembership = campMembers.find((m) => m.user_id === currentUser.id);
        const userRole = camp.owner_id === currentUser.id ? 'owner' : (myMembership?.role || 'player');

        const setting = userSettings?.find((s) => s.campaign_id === camp.id);

        campaignSummaries.push({
          campaignId: camp.id,
          campaignTitle: camp.title,
          userRole,
          totalParticipants,
          minParticipantsRequired: thresholdInfo.minParticipantsRequired,
          isEligible: thresholdInfo.isEligible,
          thresholdK: thresholdInfo.thresholdK,
          totalTrusteesN: thresholdInfo.totalTrusteesN,
          thresholdPercentage: thresholdInfo.thresholdPercentage,
          isEnabled: Boolean(setting?.is_enabled),
          updatedAt: setting?.updated_at || null,
        });
      }
    }

    // 3. Fetch trustee shards assigned to this user
    let trusteeShardsQuery = supabase
      .from('campaign_social_recovery_shards')
      .select('id, campaign_id, owner_user_id, encrypted_shard, created_at')
      .eq('trustee_user_id', currentUser.id);

    if (specificCampaignId) {
      trusteeShardsQuery = trusteeShardsQuery.eq('campaign_id', specificCampaignId);
    }

    const { data: trusteeShards, error: shardsError } = await trusteeShardsQuery;
    if (shardsError) {
      throw shardsError;
    }

    return new Response(
      JSON.stringify({
        success: true,
        campaigns: campaignSummaries,
        trusteeShards: trusteeShards || [],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err.message || 'Failed to fetch social recovery data' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};

export const POST: APIRoute = async (context) => {
  const supabase = createSupabaseServerClient(context);
  const {
    data: { user: currentUser },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !currentUser) {
    return new Response(
      JSON.stringify({ success: false, error: 'Unauthenticated' }),
      { status: 401, headers: { 'Content-Type': 'application/json' } }
    );
  }

  try {
    const body = await context.request.json();
    const { campaignId, isEnabled, shards } = body;

    if (!campaignId || !UUID_REGEX.test(campaignId)) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'campaignId is required and must be a valid UUID.',
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // 1. Verify user membership in this campaign
    const { data: campaign, error: campError } = await supabase
      .from('campaigns')
      .select('id, owner_id')
      .eq('id', campaignId)
      .maybeSingle();

    if (campError || !campaign) {
      return new Response(
        JSON.stringify({ success: false, error: 'Campaign not found.' }),
        { status: 404, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const isOwner = campaign.owner_id === currentUser.id;
    const { data: membership } = await supabase
      .from('campaign_members')
      .select('id, role')
      .eq('campaign_id', campaignId)
      .eq('user_id', currentUser.id)
      .maybeSingle();

    if (!isOwner && !membership) {
      return new Response(
        JSON.stringify({ success: false, error: 'You are not a member of this campaign.' }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // 2. Count distinct participants in this campaign
    const { data: allMembers, error: membersCountError } = await supabase
      .from('campaign_members')
      .select('user_id')
      .eq('campaign_id', campaignId);

    if (membersCountError) {
      throw membersCountError;
    }

    const distinctParticipants = new Set<string>();
    if (campaign.owner_id) distinctParticipants.add(campaign.owner_id);
    allMembers?.forEach((m) => distinctParticipants.add(m.user_id));

    const totalParticipants = distinctParticipants.size;
    const thresholdInfo = calculateCampaignThreshold(totalParticipants);

    // 3. Enforce minimum participant requirement
    if (isEnabled && !thresholdInfo.isEligible) {
      return new Response(
        JSON.stringify({
          success: false,
          error: `Minimum of ${MIN_SOCIAL_RECOVERY_PARTICIPANTS} participants (including DM) required for Social Recovery (current: ${totalParticipants}).`,
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // 4. Update or create setting with dynamic threshold
    const { error: settingsError } = await supabase
      .from('campaign_social_recovery_settings')
      .upsert(
        {
          campaign_id: campaignId,
          user_id: currentUser.id,
          is_enabled: Boolean(isEnabled),
          threshold_k: thresholdInfo.thresholdK,
          total_shards_n: thresholdInfo.totalTrusteesN,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'campaign_id,user_id' }
      );

    if (settingsError) {
      throw settingsError;
    }

    // 5. Handle Shards: If disabled, wipe all existing shards for this campaign
    if (!isEnabled) {
      const { error: deleteError } = await supabase
        .from('campaign_social_recovery_shards')
        .delete()
        .eq('campaign_id', campaignId)
        .eq('owner_user_id', currentUser.id);

      if (deleteError) {
        throw deleteError;
      }
    } else if (Array.isArray(shards) && shards.length > 0) {
      // Upsert new shards
      for (const shard of shards) {
        const { error: shardError } = await supabase
          .from('campaign_social_recovery_shards')
          .upsert(
            {
              campaign_id: campaignId,
              owner_user_id: currentUser.id,
              trustee_user_id: shard.trusteeUserId,
              encrypted_shard: shard.encryptedShard,
            },
            { onConflict: 'campaign_id,owner_user_id,trustee_user_id' }
          );

        if (shardError) {
          throw shardError;
        }
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        thresholdInfo,
        message: isEnabled
          ? `Social recovery enabled (${thresholdInfo.thresholdK} of ${thresholdInfo.totalTrusteesN} trustees required).`
          : 'Social recovery disabled and shards revoked.',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err.message || 'Failed to update social recovery' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
