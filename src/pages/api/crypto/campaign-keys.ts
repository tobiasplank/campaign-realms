import type { APIRoute } from 'astro';
import { createSupabaseServerClient } from '../../../lib/supabase';
import { toCampaignKeyKind } from '../../../types/database.types';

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
  const campaignId = url.searchParams.get('campaignId');
  // 'campaign' (default) or 'dm'; RLS only returns DM keys to DM roles
  const keyKind = toCampaignKeyKind(url.searchParams.get('keyKind') ?? 'campaign');

  if (!keyKind) {
    return new Response(
      JSON.stringify({ success: false, error: 'keyKind must be campaign or dm' }),
      { status: 400, headers: { 'Content-Type': 'application/json' } }
    );
  }

  if (!campaignId) {
    return new Response(
      JSON.stringify({ success: false, error: 'campaignId query parameter is required' }),
      { status: 400, headers: { 'Content-Type': 'application/json' } }
    );
  }

  try {
    const { data: keyRecord, error: keyError } = await supabase
      .from('campaign_keys')
      .select('campaign_id, user_id, encrypted_campaign_key, key_kind, key_version, created_at')
      .eq('campaign_id', campaignId)
      .eq('user_id', currentUser.id)
      .eq('key_kind', keyKind)
      .order('key_version', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (keyError) {
      throw keyError;
    }

    return new Response(
      JSON.stringify({
        success: true,
        campaignKey: keyRecord || null,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err.message || 'Failed to fetch campaign key' }),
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
    const { campaignId, targetUserId, encryptedCampaignKey, keyVersion = 1 } = body;
    const keyKind = toCampaignKeyKind(body.keyKind ?? 'campaign');

    if (!keyKind) {
      return new Response(
        JSON.stringify({ success: false, error: 'keyKind must be campaign or dm' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (!campaignId || !targetUserId || !encryptedCampaignKey) {
      return new Response(
        JSON.stringify({ success: false, error: 'campaignId, targetUserId and encryptedCampaignKey are required' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Verify caller is a member of the campaign
    const { data: member, error: memberError } = await supabase
      .from('campaign_members')
      .select('id, role')
      .eq('campaign_id', campaignId)
      .eq('user_id', currentUser.id)
      .maybeSingle();

    if (memberError || !member) {
      return new Response(
        JSON.stringify({ success: false, error: 'You are not an active member of this campaign' }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const { error: upsertError } = await supabase
      .from('campaign_keys')
      .upsert(
        {
          campaign_id: campaignId,
          user_id: targetUserId,
          encrypted_campaign_key: encryptedCampaignKey,
          key_kind: keyKind,
          key_version: keyVersion,
        },
        { onConflict: 'campaign_id,user_id,key_kind,key_version' }
      );

    if (upsertError) {
      throw upsertError;
    }

    return new Response(
      JSON.stringify({ success: true, message: 'Campaign key stored successfully' }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err.message || 'Failed to distribute campaign key' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
